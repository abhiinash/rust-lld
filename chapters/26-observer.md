# Chapter 26

# Observer: Distributing Change Without Tight Coordination

## Learning objectives

By the end of this chapter, you should be able to:

- notify interested components when something changes without making the originator depend on each component;
- distinguish the Observer pattern from events, callbacks, channels, and message brokers;
- implement observers with Rust traits, closures, `Arc`, and synchronization primitives;
- design subscription and unsubscription without creating unnecessary ownership problems;
- understand synchronous notification, re-entrancy, locking, and concurrent access;
- define delivery guarantees and understand what an in-memory observer system does not guarantee;
- recognise when a direct function call or return value is a better design.

## 1. The inventory change with many reactions

Imagine an inventory system used by an online store.

Whenever the quantity of a product changes, several things might need to happen:

- A dashboard should display the new quantity.
- A cache should invalidate its old inventory entry.
- A replenishment service should determine whether more stock is required.
- An audit component should record that the inventory changed.
- A notification component might inform another internal subsystem.

A straightforward implementation could put all these operations inside the inventory service:

```rust
struct Inventory {
    // Inventory data.
}

impl Inventory {
    fn change_stock(&mut self, sku: &str, quantity: u32) {
        // Update inventory.
        // Refresh dashboard.
        // Invalidate cache.
        // Check replenishment.
        // Record audit information.
        // Send notifications.
    }
}
```

This works initially, but the inventory component gradually becomes responsible for more and more unrelated operations.

It also becomes dependent on the concrete implementations of those operations. Adding a new reaction to an inventory change requires modifying the inventory service.

The design problem is not that inventory needs to perform too many lines of code. The problem is that the inventory component knows too much about what other components do.

The Observer pattern addresses this by allowing interested components to subscribe to notifications.

The inventory component announces that something happened. Subscribers decide what to do with that information.

## 2. Understanding the Observer pattern

Observer establishes a one-to-many relationship between an object and its interested subscribers.

When the observed object changes, it notifies its subscribers.

The two principal roles are:

**Subject (publisher or observable):**

- Maintains a collection of subscribers.
- Provides a way to subscribe and unsubscribe.
- Notifies subscribers when relevant changes occur.
- Does not need to know the internal implementation of each subscriber.

**Observer (subscriber):**

- Receives notifications.
- Reacts to the information provided by the subject.
- Can be implemented independently of the subject's internal representation.

The relationship looks like this:

```text
                    Inventory
                   (Subject)
                       |
              Stock quantity changes
                       |
                  StockChanged
                       |
             Notify subscribers
                       |
          +------------+------------+
          |            |            |
          v            v            v
       Dashboard     Cache      Replenishment
       Observer     Observer      Observer
```

The important property is that the subject depends on an observer interface rather than concrete dashboard, cache, or replenishment implementations.

The subscribers depend on the notification contract. They do not need access to the subject's internal data.

This reduces direct coupling, although it does not eliminate every dependency. Subscribers still depend on the event's meaning and structure.

## 3. Designing the notification

Before implementing the subject, decide what information a subscriber actually needs.

For an inventory change, a notification could contain:

```rust
#[derive(Clone, Debug)]
struct StockChanged {
    sku: String,
    quantity: u32,
}
```

This type represents a fact about the system: the stock quantity for a particular product changed.

It is useful to distinguish the notification from the inventory itself.

A subscriber does not need to receive the entire inventory object. It needs the information required to react to the change.

This is an important information-hiding boundary:

- The inventory owns and protects its internal state.
- The event communicates a relevant fact.
- Subscribers receive the information exposed by the event contract.

The event should contain enough information for its intended consumers, but it should not become a copy of the entire internal data model.

### Events are facts, not commands

An event generally describes something that has already happened.

For example:

```text
StockChanged
OrderPlaced
PaymentReceived
UserRegistered
```

A command expresses a request to perform an operation:

```text
ChangeStock
PlaceOrder
ReceivePayment
RegisterUser
```

The distinction matters because a subscriber should normally react to a fact rather than decide whether the original operation should have happened.

For example, `StockChanged` communicates that the inventory has already changed. It is not a request asking the replenishment service to change it.

This distinction becomes particularly important when event-driven architectures are introduced later in the book.

## 4. Implementing Observer with Rust traits

Rust traits provide a natural way to describe the behaviour expected from subscribers.

Start with an observer interface:

```rust
trait StockObserver: Send + Sync {
    fn on_stock_changed(&self, event: &StockChanged);
}
```

The method receives an immutable reference to the event.

The trait also has two important bounds:

- `Send` means an implementing value can be transferred between threads.
- `Sync` means references to an implementing value can be shared between threads.

These bounds are useful when subscribers are stored behind `Arc` and accessed by multiple threads.

They are not mandatory for every Observer implementation. A single-threaded application may not need them.

Now implement two independent subscribers:

```rust
struct Dashboard;

impl StockObserver for Dashboard {
    fn on_stock_changed(&self, event: &StockChanged) {
        println!(
            "Dashboard: {} now has {} units",
            event.sku,
            event.quantity
        );
    }
}

struct Replenishment;

impl StockObserver for Replenishment {
    fn on_stock_changed(&self, event: &StockChanged) {
        if event.quantity < 5 {
            println!("Replenishment required for {}", event.sku);
        }
    }
}
```

Neither subscriber needs to know that the other exists.

The dashboard displays information. The replenishment component evaluates a stock threshold.

Both implement the same notification contract.

### 4.1 Building the subject

The subject needs to store subscribers.

In a shared, multithreaded design, `Arc` allows multiple owners to hold references to the same observer. An `RwLock` allows the subscriber collection to be read or modified safely.

```rust
use std::sync::{Arc, RwLock};

#[derive(Clone, Debug)]
struct StockChanged {
    sku: String,
    quantity: u32,
}

trait StockObserver: Send + Sync {
    fn on_stock_changed(&self, event: &StockChanged);
}

#[derive(Default)]
struct Inventory {
    observers: RwLock<Vec<Arc<dyn StockObserver>>>,
}

impl Inventory {
    fn subscribe(&self, observer: Arc<dyn StockObserver>) {
        self.observers
            .write()
            .unwrap()
            .push(observer);
    }

    fn change_stock(&self, sku: &str, quantity: u32) {
        let event = StockChanged {
            sku: sku.to_owned(),
            quantity,
        };

        let observers = self.observers.read().unwrap();

        for observer in observers.iter() {
            observer.on_stock_changed(&event);
        }
    }
}
```

This demonstrates the basic relationship, but it has an important concurrency problem.

The read lock remains held while subscriber callbacks execute.

A callback might attempt to subscribe another observer, unsubscribe itself, or call another operation that needs access to the same registry. This can lead to deadlocks or other undesirable re-entrant behaviour.

A safer implementation takes a snapshot of the subscriber list before invoking callbacks.

### 4.2 Avoid holding locks while calling subscribers

```rust
use std::sync::{Arc, RwLock};

#[derive(Clone, Debug)]
struct StockChanged {
    sku: String,
    quantity: u32,
}

trait StockObserver: Send + Sync {
    fn on_stock_changed(&self, event: &StockChanged);
}

#[derive(Default)]
struct Inventory {
    observers: RwLock<Vec<Arc<dyn StockObserver>>>,
}

impl Inventory {
    fn subscribe(&self, observer: Arc<dyn StockObserver>) {
        self.observers
            .write()
            .unwrap()
            .push(observer);
    }

    fn change_stock(&self, sku: &str, quantity: u32) {
        let event = StockChanged {
            sku: sku.to_owned(),
            quantity,
        };

        let observers = {
            let registry = self.observers.read().unwrap();
            registry.clone()
        };

        for observer in observers {
            observer.on_stock_changed(&event);
        }
    }
}
```

Notice what happens here:

1. The inventory acquires a read lock.
2. It clones the vector of `Arc` handles.
3. The lock is released when the block ends.
4. It invokes each subscriber using the copied handles.

Cloning an `Arc` does not clone the underlying observer. It increments the reference count and creates another shared handle.

Consequently, the registry can be modified while callbacks are running.

This also establishes a useful notification rule: a notification uses the subscriber list as it existed when the snapshot was taken. A subscriber added afterward will not receive that particular notification.

There is still a design decision to make about concurrent notifications. If two threads call `change_stock` simultaneously, their callbacks may execute concurrently and in an order that is not guaranteed.

The lock protects the registry. It does not automatically serialize the entire notification process.

### 4.3 Subscription and unsubscription

The original subscriber collection only supports adding observers. Real applications also need a way to remove them.

One simple approach is to assign an identifier to each subscription.

```rust
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};

type ObserverId = u64;

struct Inventory {
    next_id: AtomicU64,
    observers: RwLock<Vec<(ObserverId, Arc<dyn StockObserver>)>>,
}
```

Subscription can allocate a new identifier:

```rust
impl Inventory {
    fn subscribe(
        &self,
        observer: Arc<dyn StockObserver>,
    ) -> ObserverId {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);

        self.observers
            .write()
            .unwrap()
            .push((id, observer));

        id
    }

    fn unsubscribe(&self, id: ObserverId) {
        self.observers
            .write()
            .unwrap()
            .retain(|(observer_id, _)| *observer_id != id);
    }
}
```

The `AtomicU64` provides a way to allocate identifiers without requiring a separate mutex around the counter. `Ordering::Relaxed` is sufficient for this identifier allocation because the counter is not being used to publish or synchronize other data.

The registry's `RwLock` still protects the collection itself.

This example illustrates the basic lifecycle:

```text
          Subscribe
              |
              v
       Register observer
              |
              v
       Receive notifications
              |
              v
          Unsubscribe
              |
              v
       Remove from registry
```

There is a subtle ownership detail here.

Removing a subscriber from the registry does not necessarily destroy it immediately. Another `Arc` might still own the same observer.

Also, if a notification has already cloned the subscriber list, that notification may still invoke the observer even after it has been unsubscribed.

Unsubscription prevents inclusion in future registry snapshots. It does not automatically cancel callbacks already in progress.

If an application requires stronger cancellation semantics, it needs an explicit cancellation or lifecycle mechanism.

### 4.4 Observer lifetime and ownership

Using `Arc` is convenient, but it should not be treated as a universal solution to subscriber ownership.

Consider an observer that stores an `Arc<Inventory>` so that it can query the inventory when notified.

The inventory stores an `Arc` to the observer.

The ownership graph becomes:

```text
Inventory
    |
    | Arc
    v
Observer
    |
    | Arc
    v
Inventory
```

This is a strong reference cycle.

Neither object can be destroyed because each keeps the other alive.

Possible solutions include:

- Store a `Weak<Inventory>` inside the observer when it only needs a non-owning reference.
- Avoid making the observer retain the subject.
- Move shared responsibilities into another component.
- Use a subscription handle with an explicit lifecycle.

`Weak` does not keep the referenced allocation alive. An observer can attempt to upgrade it when needed:

```rust
if let Some(inventory) = inventory.upgrade() {
    // The inventory still exists.
}
```

This is particularly useful when implementing long-lived subscriber relationships.

## 5. Observer with closures

Traits are useful when subscribers have distinct types and behaviour.

However, sometimes a full observer type is unnecessary.

Suppose an application only needs to register a small callback whenever a value changes.

Rust closures can represent this behaviour directly.

```rust
use std::sync::Mutex;

struct Signal<F> {
    subscribers: Mutex<Vec<F>>,
}

impl<F: Fn(u32)> Signal<F> {
    fn notify(&self, value: u32) {
        let subscribers = self.subscribers.lock().unwrap();

        for subscriber in subscribers.iter() {
            subscriber(value);
        }
    }
}
```

Example:

```rust
fn main() {
    let signal = Signal {
        subscribers: Mutex::new(vec![
            |value| println!("Received stock quantity: {value}"),
        ]),
    };

    signal.notify(3);
}
```

This is a compact example, but it has the same locking concern: the mutex remains held while callbacks execute.

If a callback needs to modify the subscriber collection, the program can deadlock.

A shared callback registry can instead store `Arc` handles and clone them before invocation:

```rust
use std::sync::{Arc, Mutex};

type Callback = Arc<dyn Fn(u32) + Send + Sync>;

struct Signal {
    subscribers: Mutex<Vec<Callback>>,
}

impl Signal {
    fn subscribe(&self, callback: Callback) {
        self.subscribers
            .lock()
            .unwrap()
            .push(callback);
    }

    fn notify(&self, value: u32) {
        let subscribers = {
            let registry = self.subscribers.lock().unwrap();
            registry.clone()
        };

        for subscriber in subscribers {
            subscriber(value);
        }
    }
}
```

This design allows multiple subscribers with different captured values while keeping the callback interface uniform.

For example, a closure can capture a configuration value:

```rust
let threshold = 5;

let callback: Callback = Arc::new(move |quantity| {
    if quantity < threshold {
        println!("Low stock!");
    }
});
```

The `move` keyword moves captured values into the closure.

The `Send + Sync` bounds make the callback suitable for the shared registry shown here. If the callback captures a value that is not `Send` or `Sync`, it cannot satisfy those bounds.

### Traits versus closures

| Trait-based observers | Closure-based observers |
|---|---|
| Good for named subscriber types | Good for small callbacks |
| Can expose multiple related methods | Usually represents one operation |
| Makes domain responsibilities explicit | Keeps simple reactions concise |
| Useful for larger components | Useful for lightweight notifications |
| Can be easier to test as independent types | Can be easier to construct inline |

Neither approach is inherently better.

Choose based on the complexity of the subscriber and the clarity of the resulting interface.

## 6. Synchronous and asynchronous notification

The Observer pattern describes a relationship between a subject and its subscribers. It does not require one particular execution model.

Two common approaches are synchronous and asynchronous notification.

### 6.1 Synchronous notification

In a synchronous implementation, the subject calls each observer directly.

```text
Inventory changes
       |
       v
Notify dashboard
       |
       v
Notify cache
       |
       v
Notify replenishment
       |
       v
Return to caller
```

The subject does not finish notifying subscribers until their callbacks return.

Advantages:

- Simple control flow.
- No queue infrastructure is required.
- Callback execution happens within the same process.
- Errors and execution timing can be handled directly by the caller if the API exposes them.

Disadvantages:

- A slow subscriber delays the subject's operation.
- A blocking subscriber can stall the entire notification sequence.
- One subscriber's panic may prevent later subscribers from running.
- Concurrent calls may produce overlapping notifications unless explicitly serialized.

Synchronous notification is appropriate when subscribers are quick, local, and expected to complete within the same operation.

For example, invalidating an in-memory cache might be suitable for synchronous notification.

Sending an email or calling an external service generally should not block a critical inventory update.

### 6.2 Asynchronous notification

An asynchronous design separates the publisher from the subscriber's execution.

Instead of directly invoking a callback, the subject sends a message to a queue or channel.

```text
Inventory changes
       |
       v
Publish event
       |
       v
     Queue
       |
       +-------------------+
       |                   |
       v                   v
   Subscriber A        Subscriber B
       |                   |
       v                   v
   Process event       Process event
```

The publisher can continue without waiting for every subscriber to finish.

This can improve responsiveness and isolate slow operations, but it introduces new problems:

- Messages may accumulate.
- Consumers may fall behind.
- Delivery may fail.
- Events may be processed later than expected.
- The system needs a policy for queue capacity and overload.
- Ordering may differ from the order in which changes occurred.

Asynchronous notification is not automatically more reliable. It changes the failure and timing characteristics of the system.

## 7. Observer and Rust channels

Rust's standard library provides channels for message passing.

A channel separates a sender from a receiver.

```rust
use std::sync::mpsc;

fn main() {
    let (sender, receiver) = mpsc::channel::<StockChanged>();

    let event = StockChanged {
        sku: "A-1".to_owned(),
        quantity: 4,
    };

    sender.send(event).unwrap();

    let received = receiver.recv().unwrap();

    println!("{received:?}");
}
```

This example sends one event to one receiver.

It is important not to confuse this with a complete broadcast Observer implementation.

The standard `std::sync::mpsc` channel is multi-producer, single-consumer:

- Multiple senders can send messages.
- A receiver consumes messages from the channel.
- Cloning a sender does not create another independent subscriber.
- Cloning a receiver is not supported by this standard channel API.

If several independent subscribers must each receive the same event, the publisher needs a fan-out design.

One simple approach is to maintain multiple senders and send a clone of the event to each one:

```rust
use std::sync::mpsc::Sender;

struct EventPublisher {
    subscribers: Vec<Sender<StockChanged>>,
}

impl EventPublisher {
    fn publish(&self, event: StockChanged) {
        for subscriber in &self.subscribers {
            let _ = subscriber.send(event.clone());
        }
    }
}
```

Each receiver gets its own copy of the event.

This introduces a policy decision: the example ignores send errors. A production implementation should decide whether a disconnected subscriber is removed, reported, or treated as a failure.

Channels are particularly useful when the publisher and consumer should not execute each other's code directly.

They also provide a natural boundary for moving work to another thread.

### 7.1 Bounded and unbounded channels

An unbounded channel can keep accepting messages while the consumer falls behind. This can cause memory usage to grow without a fixed upper limit.

A bounded channel limits the number of messages waiting in the queue.

Rust's standard library provides `sync_channel`:

```rust
use std::sync::mpsc;

fn main() {
    let (sender, receiver) = mpsc::sync_channel::<StockChanged>(100);

    let event = StockChanged {
        sku: "A-1".to_owned(),
        quantity: 4,
    };

    sender.send(event).unwrap();

    let received = receiver.recv().unwrap();

    println!("{received:?}");
}
```

The capacity is 100 messages.

When the bounded queue is full, `send` blocks until space becomes available or the receiver disconnects.

This is a basic form of backpressure: the producer cannot continue sending indefinitely without regard to the consumer's capacity.

Backpressure is an important systems-design concern. A system that produces work faster than it can process it needs an explicit overload policy.

Possible policies include:

- Block producers until capacity becomes available.
- Reject new work.
- Drop old or new messages when the domain permits it.
- Apply rate limits.
- Persist work for later processing.

The right choice depends on the importance of the event.

Dropping a redundant dashboard refresh may be acceptable. Dropping a financial transaction record is not.

## 8. Event delivery guarantees

An observer API should make its delivery behaviour clear.

The fact that a callback was invoked does not imply that the resulting work completed successfully or that the notification will survive a process crash.

Several dimensions need to be considered.

### 8.1 Synchronous or queued

**Synchronous:** the publisher invokes subscribers directly.

**Queued:** the publisher places an event into a queue for later processing.

This affects latency, blocking, ordering, and failure handling.

### 8.2 Best-effort or retryable

**Best-effort:** the system attempts notification but does not guarantee another attempt after failure.

**Retryable:** failed processing can be attempted again.

Retries introduce additional questions:

- How many attempts are allowed?
- How long should the system wait between attempts?
- What happens after repeated failure?
- Can processing the same event twice cause damage?

### 8.3 At-most-once or at-least-once delivery

**At-most-once:** an event is delivered zero or one times. It is not redelivered after a delivery attempt.

**At-least-once:** an event is delivered one or more times, assuming the delivery system eventually succeeds under its stated conditions.

At-least-once delivery means subscribers must tolerate duplicates.

For example, if a replenishment request is processed twice, the system should not accidentally place two identical orders.

An idempotent operation produces the same intended result when repeated with the same input.

An idempotency key can help a subscriber recognise that it has already processed a particular event.

Exactly-once processing is much harder than it sounds. Even if a message broker provides a delivery feature described as exactly-once within a particular boundary, coordinating that guarantee with an external database or service requires additional design.

Do not assume that a successful `send` call means exactly-once business processing.

### 8.4 Ordering

If an inventory quantity changes from 10 to 7 and then from 7 to 3, a subscriber may need to process those changes in that order.

A simple in-memory observer implementation does not necessarily guarantee a global order when multiple threads publish concurrently.

If ordering is important, define the ordering boundary:

- Per product?
- Per inventory?
- Per subscriber?
- Across the entire system?

A sequence number or version can help consumers identify stale or out-of-order events.

### 8.5 Durability

An in-memory observer registry and channel exist within a running process.

If the application terminates, their pending notifications disappear.

A durable event system persists events so they can be recovered and processed after a restart.

This usually requires storage, acknowledgement, retry, and recovery mechanisms.

The following table summarises the distinctions:

| Property | Basic in-memory Observer |
|---|---|
| Notification | Yes |
| Automatic retry | No |
| Persistent event storage | No |
| Survives process restart | No |
| Guaranteed ordering | Not inherently |
| Duplicate protection | Not inherently |
| Cross-process communication | No, not by itself |

The original inventory example is deliberately an in-process notification mechanism. It should not be mistaken for a durable integration system.

## 9. Re-entrancy and mutation

One of the most important problems in Observer implementations is re-entrancy.

A callback is re-entrant when its execution causes the original notification system to be entered again before the previous notification has finished.

For example:

```text
Inventory changes
       |
       v
Notify observer
       |
       v
Observer changes inventory
       |
       v
Inventory notifies observers again
       |
       v
Original notification is still active
```

This can cause:

- Recursive notification.
- Unexpected ordering.
- Repeated work.
- Infinite notification loops.
- Deadlocks when locks are held across callbacks.

Consider a subscriber that receives a stock change and then changes the stock again.

That may be a legitimate business operation, but the application must define whether the second change should generate another event and how the resulting notifications are ordered.

There is no universal solution.

Useful design techniques include:

1. Release registry locks before invoking callbacks.
2. Avoid making observers responsible for mutating the subject that notified them.
3. Use commands or a separate application service for requested state changes.
4. Use queues when notifications should be processed after the current operation.
5. Track event identifiers or versions when duplicate or recursive processing must be detected.
6. Define limits or policies for event cascades.

The goal is not to prohibit every callback from changing application state. The goal is to make those changes explicit rather than allowing hidden feedback loops.

## 10. Error handling and subscriber failure

A basic observer trait might return nothing:

```rust
trait StockObserver {
    fn on_stock_changed(&self, event: &StockChanged);
}
```

This is suitable when notifications are best-effort and subscriber failures do not need to be reported to the publisher.

But what if a subscriber can fail?

For example:

- A database-backed audit subscriber cannot write its record.
- A cache subscriber cannot contact a remote cache.
- A notification subscriber cannot reach an external service.

The interface could return a result:

```rust
trait StockObserver {
    fn on_stock_changed(
        &self,
        event: &StockChanged,
    ) -> Result<(), ObserverError>;
}
```

Now the publisher must choose how to handle errors.

Possible policies include:

**Fail fast:** stop notifying when a subscriber fails.

**Continue and collect errors:** attempt every subscriber and report failures afterward.

**Log and continue:** treat subscriber failures as non-fatal.

**Retry:** attempt the failed notification again according to a defined policy.

These policies have different consequences.

For example, fail-fast notification can prevent later subscribers from receiving an event because an earlier subscriber failed. Continue-and-collect allows other subscribers to run, but the publisher must retain and report the failures.

A return type alone does not define the delivery guarantee. The publisher's error-handling policy does.

Also, Rust panics are distinct from ordinary `Result` errors. A callback that panics can unwind through the notification loop and prevent subsequent callbacks from executing. Using `catch_unwind` is not a universal fix: panic behaviour, state consistency, and the panic strategy of the application all matter.

A robust system should not silently assume every subscriber will always succeed.

## 11. Observer versus related mechanisms

Several mechanisms can look similar because they distribute information or invoke behaviour. Their responsibilities are different.

### Observer versus direct function calls

A direct function call is appropriate when one component needs a specific operation from another component.

For example:

```text
OrderService -> PaymentService
```

If the order service must charge a payment before continuing, hiding that dependency behind a general event notification may make the workflow harder to understand.

Use Observer when multiple interested components should react independently to a change.

### Observer versus callbacks

A callback is a function or callable value that another component invokes later.

Observer is a broader subscription relationship involving one subject and potentially multiple subscribers.

A closure-based Observer implementation uses callbacks, but not every callback system is an Observer implementation.

### Observer versus channels

Observer often means the subject directly invokes registered subscribers.

A channel transfers messages between senders and receivers. It separates the sender from the receiver's execution.

A channel can be used to implement asynchronous Observer-like notification, but it is a different communication mechanism.

### Observer versus event-driven architecture

Observer is commonly an in-process design pattern.

Event-driven architecture is a broader architectural style in which components communicate through events. It may involve event brokers, durable storage, multiple services, retries, consumer groups, and independent deployment.

An in-memory `Vec<Arc<dyn StockObserver>>` is not an event-driven architecture by itself.

### Observer versus Mediator

Mediator centralises communication and coordination between components.

Observer distributes notifications from a subject to interested subscribers.

A mediator may use events internally, and an Observer system may have a publisher that resembles a mediator, but their primary design intentions differ.

### Observer versus State

State makes state-dependent behaviour and valid transitions explicit.

Observer distributes information about changes.

For example, an order state machine may transition from `Pending` to `Shipped`. An Observer notification can then inform interested components that the transition occurred.

The two patterns can complement each other.

## 12. When should you use Observer?

Observer is useful when a component changes and multiple independent components need to react without the original component depending on their concrete implementations.

Typical applications include:

- User-interface updates.
- Cache invalidation.
- In-process application notifications.
- Monitoring and metrics.
- Internal domain notifications.
- Plugin notification hooks.
- Components reacting to changes in shared configuration.

However, Observer is not always the right solution.

Avoid introducing it when:

- There is only one known consumer and a direct function call is clearer.
- The caller needs the result of an operation immediately.
- The workflow requires a strict sequence of operations.
- The notification relationship hides important business dependencies.
- A durable, cross-process delivery mechanism is required but only an in-memory registry is being implemented.
- The application has so many event subscriptions that understanding the flow becomes difficult.

Observer reduces direct coupling, but excessive use can create indirect coupling and make execution flow difficult to follow.

A developer may see an inventory change and have no obvious way to determine which components react to it.

The solution is not to avoid events entirely. It is to keep subscription boundaries visible, name events clearly, and document important side effects.

## 13. Practical design checklist

Before implementing an Observer system, answer these questions.

**Ownership**

- Who owns the subject?
- Who owns the subscribers?
- Can subscribers outlive the subject?
- Could strong reference cycles occur?

**Subscription lifecycle**

- How does a subscriber register?
- How does it unsubscribe?
- What happens to callbacks already in progress?
- Can duplicate subscriptions occur?

**Execution**

- Are callbacks synchronous or queued?
- Can callbacks execute concurrently?
- Is notification order important?
- Can a callback re-enter the subject?

**Failure handling**

- What happens when a subscriber returns an error?
- Can a subscriber panic?
- Are notifications retried?
- Can duplicate processing cause damage?

**Delivery**

- Is best-effort delivery sufficient?
- Is persistence required?
- Is ordering required?
- Is backpressure necessary?

These questions turn Observer from a simple collection of callbacks into an intentional communication boundary.

## 14. Exercises

### Exercise 1 — Implement unsubscribe safely

Extend the inventory Observer implementation to support subscription identifiers and unsubscription.

Requirements:

- Assign a unique identifier to every subscription.
- Remove a subscriber using its identifier.
- Ensure the registry lock is not held while callbacks execute.
- Document what happens if a subscriber is removed while a notification is already in progress.

### Exercise 2 — Add typed stock events

Instead of using a single `StockChanged` structure, define an event enum:

```rust
enum InventoryEvent {
    StockAdded {
        sku: String,
        quantity: u32,
    },
    StockRemoved {
        sku: String,
        quantity: u32,
    },
    StockReserved {
        sku: String,
        quantity: u32,
    },
}
```

Implement a subscriber that reacts differently to each event.

Consider whether the enum communicates the domain more accurately than a generic quantity-change event.

### Exercise 3 — Compare observers and bounded channels

Implement the same inventory notification workflow in two ways:

1. A synchronous Observer implementation using traits.
2. A channel-based implementation using `sync_channel`.

Compare:

- Publisher responsibilities.
- Subscriber execution.
- Queue capacity.
- Behaviour when the consumer is slow.
- Error handling.
- Ownership and thread boundaries.

Explain which design is more appropriate for a dashboard and which might be more appropriate for background processing.

### Exercise 4 — Prevent re-entrant mutation

Create an observer that reacts to a stock change by requesting another inventory operation.

Identify how recursive notifications could occur.

Redesign the workflow so that the observer does not silently mutate the subject during notification.

Consider whether a separate command or queued operation would make the flow easier to understand.

### Exercise 5 — Document delivery guarantees

Write a short contract for an Observer implementation.

Specify:

- Synchronous or asynchronous delivery.
- Best-effort or retryable processing.
- At-most-once or at-least-once delivery, if applicable.
- Ordering guarantees.
- Behaviour when a subscriber fails.
- Whether events survive process termination.

Do not claim guarantees that the implementation does not actually provide.

### Exercise 6 — Handle subscriber errors

Change the observer method to return `Result`.

Implement a publisher that continues notifying other subscribers even if one subscriber fails.

Collect the errors and return them to the caller.

Explain why this differs from a fail-fast notification policy.

### Exercise 7 — Investigate ownership cycles

Create a subject that stores observers using `Arc`.

Make one observer retain a strong `Arc` reference to the subject.

Explain why this can prevent both values from being dropped.

Redesign the relationship using `Weak` and compare the two ownership graphs.

## Chapter summary

The Observer pattern establishes a one-to-many notification relationship. A subject announces changes, and interested subscribers react without requiring the subject to know their concrete implementations.

Rust can implement Observer using:

- Traits for explicit subscriber interfaces.
- Closures for lightweight callbacks.
- `Arc` for shared ownership.
- `Mutex` and `RwLock` for synchronizing shared registries.
- Channels for message-based and potentially asynchronous communication.
- `Weak` for non-owning references that help avoid strong reference cycles.

The most important implementation detail is to avoid invoking arbitrary subscriber code while holding a lock on the subscriber registry. Snapshotting shared handles before notification is one practical solution.

Observer does not automatically provide retries, durable storage, ordering, or exactly-once processing. Those are delivery and architecture decisions that must be designed separately.

Use Observer when independent components genuinely need to react to changes. Prefer direct calls when the dependency is explicit and a result is required. Use channels or durable event infrastructure when the execution and delivery requirements go beyond simple in-process notification.

**The central design principle is simple: distribute knowledge of a change without distributing ownership of the component that produced it.**