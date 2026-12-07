# Chapter 33 

# Message Passing and Actor-Based Design

## Learning objectives

By the end of this chapter, you should be able to:

- use message ownership instead of exposing shared mutable objects;
- distinguish message passing from the actor model;
- define actor commands, responses, and protocols;
- use Rust channels to communicate between threads;
- understand `Send`, ownership transfer, and the limits of channel-based concurrency;
- distinguish bounded and unbounded mailboxes;
- reason about backpressure, message ordering, and failure handling;
- design actor shutdown and lifecycle management;
- understand supervision and state recovery;
- distinguish an actor from a thread pool, event bus, and ordinary message queue.

---

## 1. The problem: multiple components want to change the same state

Imagine a server responsible for maintaining an account balance.

Several parts of the application may need to perform operations:

- a payment handler wants to deposit money;
- a withdrawal handler wants to subtract money;
- a reporting component wants to read the current balance;
- a background task wants to reconcile transactions.

A straightforward implementation might put the balance behind a mutex:

```rust
use std::sync::{Arc, Mutex};

struct Account {
    balance: Mutex<u64>,
}

fn main() {
    let account = Arc::new(Account {
        balance: Mutex::new(1_000),
    });

    let account_for_worker = Arc::clone(&account);

    let worker = std::thread::spawn(move || {
        let mut balance = account_for_worker.balance.lock().unwrap();
        *balance -= 100;
    });

    worker.join().unwrap();
}
```

This is a valid approach for a simple shared counter or account. `Arc` provides shared ownership, while `Mutex` ensures that only one thread accesses the protected value at a time.

However, this design introduces a synchronization boundary.

Every operation that needs the balance must acquire the mutex. As the system grows, additional questions appear:

- Which operations are allowed to modify the balance?
- What happens if a thread holds the lock for too long?
- Can one operation accidentally hold a lock while waiting for another operation?
- How do we guarantee that every balance mutation follows the same rules?
- How do we coordinate several operations that must happen in a particular order?

A mutex protects memory from concurrent access. It does not automatically establish a good application-level protocol.

One alternative is to stop sharing the mutable object directly.

Instead, give one component exclusive ownership of the state and let other components communicate with it through messages.

That is the central idea behind message-passing designs.

## 2. Message passing: communicate through owned values

Message passing replaces direct access to another component's mutable state with communication through messages.

Instead of asking for a reference to an account and modifying its balance, a caller sends a request:

```text
Deposit(500)
```

The component responsible for the account receives the request, validates it, updates its own state, and optionally sends a response.

Conceptually:

```text
Payment Handler
      |
      | Deposit(500)
      v
Account Component
      |
      | validates and updates balance
      v
Response: Success
```

The caller does not need direct access to the account's internal balance.

This creates an important boundary:

- The sender owns the message before sending it.
- The receiver obtains the message through the communication mechanism.
- The receiver decides how the message affects its internal state.
- The sender does not directly mutate the receiver's state.

In Rust, ownership makes this model particularly useful. A message can transfer ownership of its data to another thread without requiring the sender to share a mutable reference.

For example:

```rust
use std::sync::mpsc;

fn main() {
    let (sender, receiver) = mpsc::channel::<String>();

    let worker = std::thread::spawn(move || {
        let message = receiver.recv().unwrap();
        println!("Received: {message}");
    });

    let message = String::from("Process this request");

    sender.send(message).unwrap();

    worker.join().unwrap();
}
```

The `String` is moved into the channel. The receiving thread obtains ownership of it.

The sender cannot continue using the original `String` after moving it.

This is a fundamental difference from passing a shared mutable object around.

### 2.1 Why ownership matters

Consider a mutable object shared across several threads.

Each thread needs a synchronization mechanism before it can modify the object safely. In Rust, this typically means using types such as `Mutex`, `RwLock`, or atomic types.

With message passing, the receiver can own the object outright.

The sender does not need to acquire a lock on that object's internal state because it does not directly access that state.

This does not mean message passing eliminates synchronization entirely. Channels themselves coordinate communication, and the receiver must still process messages safely. It means that the application can centralize mutation rather than allowing several threads to compete for access to the same object.

### 2.2 Message passing does not mean every operation needs a thread

A common mistake is to assume that message passing automatically requires a separate thread for every component.

It does not.

A message queue can be processed:

- by a dedicated operating-system thread;
- by one worker in a thread pool;
- by an asynchronous task;
- by an event loop;
- by a process on another machine.

Message passing describes the communication mechanism. It does not prescribe how the receiver is scheduled.

This distinction becomes important when designing larger concurrent systems.

---

## 3. The actor model: a component that owns its state

The actor model takes message passing further.

An actor is an independent computational unit with three central characteristics:

1. **Private state:** the actor owns its internal state.
2. **Mailbox:** the actor receives messages through a communication mechanism.
3. **Message-driven behavior:** the actor processes messages and decides what to do with them.

An actor generally does not expose its mutable internal state directly. Other components interact with it through the messages it accepts.

A conceptual actor looks like this:

```text
                 Messages
                    |
                    v
             +-------------+
             |   Mailbox   |
             +-------------+
                    |
                    v
             +-------------+
             |    Actor    |
             |             |
             | Private     |
             | State       |
             |             |
             | Message     |
             | Handler     |
             +-------------+
                    |
                    v
               Responses
```

For example, a shopping-cart actor might accept:

```text
AddItem(product_id, quantity)
RemoveItem(product_id)
GetTotal
Checkout
Shutdown
```

It owns the cart state and processes each request according to its rules.

The important property is not that the actor runs on a separate thread. It is that the actor is responsible for its own state and exposes a controlled communication protocol.

### 3.1 Actors and state ownership

Suppose an actor owns:

```rust
struct Cart {
    items: Vec<String>,
}
```

Other components should not receive a mutable reference to `items`.

Instead, they send messages requesting changes:

```rust
enum CartMessage {
    AddItem(String),
    RemoveItem(String),
}
```

The actor receives these messages and applies the corresponding operations.

This makes the actor responsible for preserving the cart's invariants.

For example, if the cart must never contain duplicate product IDs, the actor can enforce that rule in one place.

Without this boundary, every component that modifies the cart would need to remember the same invariant.

### 3.2 An actor is a design boundary, not a magic concurrency primitive

The actor model does not automatically guarantee:

- durable message delivery;
- exactly-once processing;
- automatic recovery after a crash;
- distributed communication;
- unlimited scalability;
- freedom from deadlocks in the rest of the application.

Those properties require additional mechanisms and explicit design decisions.

An actor is primarily an ownership and communication model. Its reliability depends on the mailbox, runtime, persistence, supervision, and failure-handling policies surrounding it.

---

## 4. Building an actor with Rust channels

Rust's standard library provides `std::sync::mpsc`, which stands for multiple producer, single consumer.

It provides a channel with:

- one receiver;
- one or more senders, because `Sender` can be cloned;
- messages transferred between sender and receiver.

The receiver is the consumer of the channel. A standard `mpsc` channel does not provide multiple independent receivers competing for messages.

Let's implement the counter actor from the original chapter.

### 4.1 The counter actor

```rust
use std::sync::mpsc;

#[derive(Debug)]
enum CounterMessage {
    Increment,
    Value(mpsc::Sender<u64>),
}

fn spawn_counter() -> mpsc::Sender<CounterMessage> {
    let (sender, receiver) = mpsc::channel::<CounterMessage>();

    std::thread::spawn(move || {
        let mut value = 0u64;

        for message in receiver {
            match message {
                CounterMessage::Increment => {
                    value += 1;
                }

                CounterMessage::Value(response) => {
                    let _ = response.send(value);
                }
            }
        }
    });

    sender
}

fn main() {
    let actor = spawn_counter();

    actor.send(CounterMessage::Increment).unwrap();

    let (sender, receiver) = mpsc::channel();

    actor.send(CounterMessage::Value(sender)).unwrap();

    println!("{}", receiver.recv().unwrap());
}
```

The actor runs inside a separate thread.

Its mutable state is:

```rust
let mut value = 0u64;
```

Only the actor thread can directly access this variable.

Other threads cannot obtain a mutable reference to it. They can only send messages requesting an operation.

The actor processes messages sequentially because it has one receiver and one message-processing loop.

### 4.2 Understanding the message protocol

The message enum defines the operations that callers are allowed to request:

```rust
enum CounterMessage {
    Increment,
    Value(mpsc::Sender<u64>),
}
```

There are two message variants.

**Increment**

Requests the actor to increment its internal counter.

**Value**

Requests the current counter value. The message includes a sender that the actor can use to return the result.

The response sender is important because the original request and its response travel in opposite directions.

```text
Caller                         Counter Actor

  |                                  |
  | -------- Increment ------------> |
  |                                  |
  |                         Update counter
  |                                  |
  | -------- Value(sender) --------> |
  |                                  |
  |                         Read counter
  |                                  |
  | <-------- response --------------|
  |                                  |
```

This pattern is commonly called request-response communication.

### 4.3 Why use a channel for the response?

A message queue is generally one-directional: the sender sends a message, and the receiver receives it.

A request-response interaction needs a way to return the result.

One simple approach is to create a second channel for each request that needs a response.

The caller sends the response sender as part of the request. The actor uses it to send the result back.

This is sometimes described as a one-shot response channel.

It is useful for operations such as:

- reading an account balance;
- requesting a configuration value;
- checking whether a resource exists;
- asking a worker to perform an operation and return its result.

The caller can block while waiting for the response, or use a non-blocking or asynchronous design when appropriate.

### 4.4 A limitation in the original counter

The original example uses:

```rust
value += 1;
```

This can overflow `u64` in certain build configurations and should not be treated as a complete production policy.

A more explicit design uses checked arithmetic:

```rust
match value.checked_add(1) {
    Some(next) => value = next,
    None => {
        // Handle counter overflow.
    }
}
```

The application must decide what overflow means:

- reject the operation;
- report an error;
- stop the actor;
- use a larger or different representation.

The actor model does not decide domain rules for you.

---

## 5. `Send` and ownership across threads

Rust's type system prevents many unsafe forms of cross-thread access.

When a value is transferred into a newly spawned thread, it generally needs to satisfy the `Send` trait.

`Send` indicates that ownership of a value can safely be transferred between threads.

For example, a `String` is `Send`, so it can be moved into a thread.

A type containing a non-thread-safe raw pointer or certain thread-bound resources may not be `Send`.

This matters when designing actor messages.

A message sent through a thread-based channel must be suitable for transfer to the receiving thread. In practice, the message type and its contained values need to satisfy the required thread-safety bounds.

Consider:

```rust
enum Message {
    Store(String),
    Read,
}
```

This is suitable for communication between threads because `String` can be transferred safely.

The sender transfers ownership of the string, and the receiver becomes responsible for it.

### 5.1 `Send` is not the same as `Sync`

These traits solve different problems.

- `Send`: ownership can move safely between threads.
- `Sync`: shared references can be used safely across threads.

A type being `Send` does not automatically mean that shared references to it can be used across threads.

This distinction matters because message passing often transfers ownership rather than sharing references.

It is one reason message-oriented designs can reduce the need for shared mutable state.

However, do not assume that every actor implementation is free of `Arc`, `Mutex`, or `RwLock`. Actors may still share immutable configuration, communicate with shared services, or use synchronization internally.

The goal is to make ownership and mutation boundaries explicit, not to ban synchronization primitives.

---

## 6. Designing message protocols

A message enum is more than a convenient way to represent data.

It defines the protocol through which an actor can be used.

A poorly designed protocol can make an otherwise well-structured actor difficult to use.

Consider a simple account actor.

```rust
enum AccountMessage {
    Deposit(u64),
    Withdraw(u64),
    GetBalance,
}
```

This is enough to describe basic requests, but it does not provide a way to return results or communicate errors.

A more expressive protocol might be:

```rust
use std::sync::mpsc;

enum AccountMessage {
    Deposit {
        amount: u64,
        reply: mpsc::Sender<Result<u64, AccountError>>,
    },

    Withdraw {
        amount: u64,
        reply: mpsc::Sender<Result<u64, AccountError>>,
    },

    GetBalance {
        reply: mpsc::Sender<u64>,
    },
}

enum AccountError {
    InvalidAmount,
    InsufficientFunds,
    BalanceOverflow,
}
```

Now each request carries the information required to perform an operation and, where necessary, a channel for returning its result.

The message protocol makes several design decisions visible:

- Which operations are allowed?
- What information does each operation require?
- Which operations return values?
- Which operations can fail?
- What errors can callers expect?

### 6.1 Commands and queries

It is useful to distinguish commands from queries.

A **command** asks the actor to perform an operation that may change its state.

Examples:

```text
Deposit(500)
Withdraw(100)
AddItem(product_id)
```

A **query** asks for information without intentionally changing the actor's state.

Examples:

```text
GetBalance
GetCartItems
GetStatus
```

This resembles the command-query distinction introduced earlier in the book.

The distinction is useful because commands and queries often have different response requirements.

A command may return a success or failure result. A query generally returns some representation of the current state.

It is also important not to expose the actor's internal state directly as a response. Return the information callers need, rather than handing out internal mutable structures.

### 6.2 Avoid overly generic messages

A protocol such as:

```rust
enum Message {
    Execute(String),
    Get(String),
}
```

may appear flexible, but it hides the operations supported by the actor.

Callers have to know what strings are valid and what each string means.

Typed message enums make invalid requests harder to represent and easier to discover through the type system.

A generic payload can still be appropriate at a deliberately extensible boundary, but it should not replace a clear protocol without a reason.

### 6.3 Protocol evolution

As an application grows, an actor may need new operations or changed response types.

Treat its message enum as an interface.

When changing it, consider:

- existing callers;
- whether new variants change behavior;
- whether a response type needs more information;
- whether the actor's invariants are changing;
- whether the protocol crosses a process or network boundary.

Within a single Rust program, the compiler helps identify callers that must be updated when an enum changes.

Across process boundaries, the protocol needs a versioning and serialization strategy. A Rust enum alone is not a stable network contract.

---

## 7. Bounded and unbounded mailboxes

The mailbox is the actor's incoming message queue.

Its capacity has architectural consequences.

Rust's standard library offers two useful channel constructors:

```rust
std::sync::mpsc::channel()
```

and:

```rust
std::sync::mpsc::sync_channel(capacity)
```

The first creates an unbounded channel.

The second creates a bounded synchronous channel with a specified capacity.

### 7.1 Unbounded channels

An unbounded channel can continue accepting messages while the receiver is slower than the senders.

Consider a service that receives 10,000 requests per second but can process only 2,000.

If messages continue accumulating, the queue grows.

That can cause:

- increasing memory consumption;
- longer waiting times;
- delayed responses;
- greater recovery cost after a failure.

The sender may successfully enqueue a message even though the receiver is far behind.

An unbounded queue does not mean unlimited system capacity. It means the queue does not impose a fixed message-count limit.

### 7.2 Bounded channels

A bounded channel limits the number of queued messages.

```rust
use std::sync::mpsc;

fn main() {
    let (sender, receiver) = mpsc::sync_channel::<String>(10);

    sender.send(String::from("Request")).unwrap();

    let message = receiver.recv().unwrap();

    println!("{message}");
}
```

The capacity is ten messages.

When the queue is full, a call to `send` blocks until space becomes available or the receiver disconnects.

A bounded channel introduces backpressure: the receiver's processing capacity can influence how quickly senders submit more work.

There is also a special case:

```rust
mpsc::sync_channel::<String>(0)
```

A capacity of zero creates a rendezvous channel. A send must synchronize with a corresponding receive rather than placing a message into a waiting buffer.

### 7.3 Blocking is not always the right policy

A bounded channel prevents unlimited queue growth, but blocking can introduce new problems.

For example:

- a request-handling thread may become blocked;
- several blocked senders may consume worker capacity;
- cyclic communication can create deadlocks;
- shutdown may become difficult if a sender is blocked indefinitely.

The correct policy depends on the system.

Possible approaches include:

- block until capacity is available;
- reject the request when capacity is unavailable;
- drop low-priority messages;
- apply timeouts;
- use separate queues for different classes of work;
- reduce incoming work through rate limiting.

The standard library's `sync_channel` provides blocking send semantics. It does not directly provide an asynchronous `send().await` operation or a built-in timeout-based mailbox API.

For asynchronous bounded channels, applications commonly use an asynchronous runtime and its channel implementation.

### 7.4 Backpressure is an architectural decision

Backpressure is not merely a queue configuration.

It defines what happens when demand exceeds processing capacity.

For example, consider a notification service.

If the service cannot keep up, it might be acceptable to delay notification delivery. A payment authorization service may have a stricter requirement: it may need to reject or defer requests rather than silently dropping them.

The system must decide what overload means for each operation.

---

## 8. Message ordering and concurrency

A single actor processing one mailbox sequentially can provide a useful ordering boundary.

If it receives:

```text
Deposit(100)
Withdraw(50)
GetBalance
```

and processes them in that order, the query observes the result of the preceding operations.

This makes the actor's state transitions easier to reason about.

However, do not confuse this with a universal ordering guarantee.

### 8.1 Multiple senders

When multiple senders submit messages concurrently, the application should not assume a meaningful global order between independent senders unless the channel or protocol explicitly guarantees the required ordering.

Even if each sender submits its own messages sequentially, messages from different senders may be interleaved.

If the order matters, design it explicitly.

Possible solutions include:

- one coordinator that establishes the order;
- sequence numbers;
- a single producer;
- per-entity ordering;
- an explicit transaction or command protocol.

### 8.2 One actor can become a bottleneck

An actor processes its mailbox sequentially when its handler loop performs one message at a time.

This is useful for state consistency, but it limits the throughput of that actor.

If one actor handles every customer account, a busy customer can affect unrelated customers.

A common design is to partition work:

```text
             Account Router
                    |
          +---------+---------+
          |         |         |
          v         v         v
       Actor A   Actor B   Actor C
       Account   Account   Account
       Group 1   Group 2   Group 3
```

Each actor owns a subset of the state.

This can improve concurrency while preserving a single-writer boundary for each partition.

But partitioning introduces additional questions:

- How is a message routed to the correct actor?
- Can two actors modify the same logical resource?
- How are operations spanning several actors coordinated?
- What happens when one actor is unavailable?

The answer depends on the domain. Do not split actors merely to create more threads.

---

## 9. Actor lifecycle: startup, shutdown, and failure

A thread-based actor is a resource with a lifecycle.

It must be created, communicated with, and eventually stopped.

A simple `std::thread::spawn` starts the actor, but the original counter example discards the returned `JoinHandle`.

That means the caller cannot explicitly join the actor thread.

A more deliberate design retains both the sender and the join handle.

Conceptually:

```rust
struct CounterActor {
    sender: std::sync::mpsc::Sender<CounterMessage>,
    thread: std::thread::JoinHandle<()>,
}
```

The actor handle represents the caller's access to the actor and its thread lifecycle.

### 9.1 Explicit shutdown

An actor should have a defined shutdown policy.

One approach is to add a shutdown message:

```rust
enum CounterMessage {
    Increment,
    Shutdown,
}
```

The actor's message loop can stop when it receives that variant:

```rust
for message in receiver {
    match message {
        CounterMessage::Increment => {
            // Update the counter.
        }

        CounterMessage::Shutdown => {
            break;
        }
    }
}
```

The owner can send `Shutdown` and then join the thread.

This is preferable to relying on the process ending to terminate background work.

A real actor may also need to:

- finish or reject outstanding requests;
- flush buffered writes;
- release resources;
- notify dependent components;
- record its final state.

The shutdown protocol should define whether the actor stops immediately or drains its mailbox first.

### 9.2 Channel disconnection

A receiver's iteration ends when all senders have been dropped and the channel is disconnected.

This provides one natural way to terminate an actor.

However, it is not the same as an explicit shutdown protocol.

Dropping every sender communicates that no more messages will arrive. It does not tell the actor whether it should finish pending work, flush resources, or perform a final operation.

Use channel disconnection when that behavior is sufficient. Use an explicit shutdown message when the lifecycle requires more control.

### 9.3 Actor panics

A panic in an actor thread can terminate its processing loop.

The thread's `JoinHandle` can reveal that the thread panicked when it is joined.

But what happens to messages that were waiting in the mailbox?

What happens to the actor's state?

What happens to callers waiting for responses?

These questions cannot be answered by the channel alone.

A production design must decide what failure means to the rest of the application.

---

## 10. Supervision and recovery

Supervision is the mechanism through which a system observes and responds to the failure of an actor or worker.

A supervisor may decide to:

- restart a failed actor;
- restart it using recovered state;
- stop it permanently;
- escalate the failure to another component;
- isolate the failure and continue operating elsewhere.

Consider an actor responsible for maintaining a shopping cart.

If it crashes, a supervisor might restart it.

But restarting the thread with an empty cart is not necessarily recovery.

The original state may have existed only in memory and may have been lost.

### 10.1 Restarting is not the same as recovering

A restart creates a new actor instance.

Recovery reconstructs the state that the actor needs to continue.

These are separate operations.

For example:

```text
Supervisor
    |
    | detects failure
    v
Restart Actor
    |
    | load previous state
    v
Restore State
    |
    v
Resume Processing
```

State recovery may involve:

- a database;
- a persisted snapshot;
- an event log;
- a durable message queue;
- a replicated state store.

The correct strategy depends on how important the actor's state is and what durability guarantees the system needs.

### 10.2 Messages and crash boundaries

Suppose an actor receives a payment request.

It updates an in-memory balance and then crashes before sending the response.

The caller does not know whether the operation happened.

If the caller retries, the same operation might execute twice.

This is not solved simply by restarting the actor.

The system needs a strategy for identifying repeated requests, such as idempotency keys or durable request records.

This connects directly to Chapter 32's discussion of at-least-once delivery and idempotent consumers.

### 10.3 Supervision is not automatically provided by Rust threads

Rust's standard threading library gives you threads, channels, and join handles.

It does not provide a complete actor runtime with automatic supervision trees, restart strategies, persistent mailboxes, or distributed recovery.

Those behaviors must be implemented by the application or supplied by an actor framework.

Do not mistake the ability to spawn a thread for a complete supervision system.

---

## 11. Actors versus mutex-based shared state

Both actors and mutexes can protect mutable state. They solve the problem in different ways.

| Concern | Mutex-based design | Actor-based design |
|---|---|---|
| State access | Shared through synchronized access | Owned by the actor |
| Mutation | Callers acquire a lock | Callers send messages |
| Communication | Direct method calls after locking | Message protocol |
| Ordering | Depends on locking and scheduling | Sequential within one processing loop |
| Backpressure | Not inherently provided | Can be modelled through mailbox capacity |
| Failure handling | Lock poisoning and thread failure need consideration | Actor failure and supervision need consideration |
| Complexity | Often simpler for small shared state | Requires protocol and lifecycle design |

### When a mutex is a good choice

Use a mutex when:

- the shared state is small;
- operations are short;
- direct access is natural;
- contention is low;
- the synchronization boundary is easy to understand.

A counter protected by a mutex may be simpler than a dedicated actor.

### When an actor is a good choice

An actor can be useful when:

- state has a clear single owner;
- many components request operations on that state;
- operations need to be processed in a controlled order;
- the component has a meaningful message protocol;
- direct shared access would make invariants difficult to enforce;
- the component needs an independent lifecycle.

Neither approach is universally superior.

The choice should follow the ownership, concurrency, and lifecycle requirements of the system.

---

## 12. Actors versus thread pools

An actor and a thread pool are not interchangeable.

A thread pool is primarily a mechanism for executing independent tasks using a limited number of worker threads.

An actor is a state-owning component that processes messages according to a protocol.

Consider a file-processing application.

A thread pool might execute:

```text
Resize image A
Resize image B
Resize image C
```

These tasks can be distributed among available workers.

An actor might own a particular document and process:

```text
Open
Edit
Save
Close
```

The actor is responsible for preserving the document's state and operation order.

A system can use both:

```text
Incoming Requests
        |
        v
     Router
        |
        +----------+
        |          |
        v          v
    Actor A     Actor B
        |          |
        +----------+
             |
             v
       Thread Pool
       Independent
       Background Tasks
```

Actors manage state and protocols. Thread pools provide execution capacity for independent work.

A well-designed system can combine them rather than choosing one model for everything.

---

## 13. Actors versus event-driven architecture

Chapter 32 introduced event-driven architecture.

Both approaches involve messages, but their scope and purpose differ.

**Event-driven architecture** describes a system in which components communicate through events representing facts that have happened.

For example:

```text
OrderPlaced
PaymentCompleted
InvoiceGenerated
```

An event generally communicates that something occurred.

**Actor-based design** describes components that own state and communicate through messages.

An actor's messages can be commands, queries, responses, or notifications.

For example:

```text
Deposit(500)
GetBalance
BalanceUpdated(1500)
```

The distinction is important:

- An event describes a fact.
- A command requests an action.
- A query requests information.
- An actor owns state and processes its protocol.

An actor system may use events, but it is not the same thing as an event-driven architecture.

For example, an account actor might receive a `Deposit` command, update its state, and publish a `BalanceChanged` event.

These concepts can coexist.

---

## 14. Actors and distributed systems

The actor model is not limited to threads inside one process.

An actor-oriented architecture can also distribute actors across processes or machines.

In that situation, messages may travel over a network rather than through an in-memory channel.

However, network communication introduces additional failure modes:

- messages can be delayed;
- connections can break;
- responses can be lost;
- senders can retry;
- receivers can restart;
- machines can become unavailable;
- message serialization and schema compatibility become necessary.

A local Rust channel and a distributed actor message are not equivalent.

A local channel transfers values within one process and follows the guarantees of its implementation. A network protocol needs explicit delivery, retry, identity, serialization, authentication, and failure semantics.

Do not assume that because a local actor works with `std::sync::mpsc`, it can be distributed by simply replacing the channel with a network connection.

That is a separate architectural problem.

---

## 15. Common mistakes

### 15.1 Creating an actor for every small object

A dedicated actor introduces a mailbox, message types, lifecycle, and communication overhead.

A simple struct with ordinary methods may be enough.

Use actors when the ownership and communication boundary provides real value.

### 15.2 Treating a channel as a complete actor implementation

A channel transports messages.

It does not automatically provide:

- state ownership;
- domain invariants;
- supervision;
- persistence;
- restart behavior;
- overload policies.

Those are responsibilities of the actor design and its surrounding infrastructure.

### 15.3 Using an unbounded mailbox without considering load

An unbounded queue can grow when incoming work exceeds processing capacity.

A system that accepts every message may eventually exhaust memory.

Choose mailbox capacity and overload behavior deliberately.

### 15.4 Returning internal mutable state

Giving callers direct access to an actor's internal state undermines the ownership boundary.

Return values or immutable snapshots that expose only what callers need.

### 15.5 Ignoring shutdown

Background actors should not simply be abandoned.

Define how they stop, how pending messages are handled, and how resources are released.

### 15.6 Restarting without considering state

A restarted actor may lose its in-memory state.

If recovery matters, design persistence or reconstruction before relying on restarts.

### 15.7 Blocking while waiting for another actor

Suppose Actor A sends a request to Actor B and blocks waiting for the response. If Actor B is itself waiting for Actor A, the system can deadlock.

Avoid cyclic synchronous request-response dependencies. Consider asynchronous replies, explicit workflow coordination, timeouts, or restructuring the ownership boundaries.

### 15.8 Confusing message order with transaction guarantees

Sequential message processing can establish a useful local order, but it does not make several operations across actors atomic.

If an operation spans several actors or services, it may require a transaction, a coordinator, or a compensating workflow.

---

## 16. When to use actor-based design

Actors are especially useful when a component has:

- mutable state with clear ownership;
- operations that must be serialized;
- a defined command and response protocol;
- independent lifecycle requirements;
- a need to isolate concurrent callers from internal implementation.

Examples include:

- connection managers;
- session managers;
- game entities;
- per-customer account processors;
- device controllers;
- background job coordinators;
- stateful protocol handlers.

Actors are less attractive when:

- state is simple and rarely accessed concurrently;
- ordinary function calls are sufficient;
- a mutex is easier to reason about;
- the system would create excessive message-passing overhead;
- the component does not have a meaningful independent lifecycle.

The actor model should solve a real ownership or coordination problem, not become a mandatory abstraction for every component.

---

## 17. Exercises

### Exercise 1 — Extend the counter

Add a decrement operation to the counter actor.

Requirements:

- define a new message variant;
- prevent underflow;
- decide how the actor communicates failure;
- preserve the actor's exclusive ownership of the counter.

### Exercise 2 — Handle overflow

Update the increment operation to use checked arithmetic.

Decide what happens when the counter reaches `u64::MAX`.

Should the actor reject the operation, return an error, or terminate?

Explain your choice.

### Exercise 3 — Implement actor shutdown

Add an explicit shutdown message.

Requirements:

- stop accepting new work according to a documented policy;
- allow the actor thread to terminate;
- retain and join the thread handle;
- explain what happens to messages already waiting in the mailbox.

### Exercise 4 — Introduce a bounded mailbox

Replace the unbounded channel with `sync_channel`.

Experiment with a small capacity and a slow receiver.

Explain what happens when the mailbox becomes full.

Discuss the advantages and disadvantages of blocking senders.

### Exercise 5 — Recover actor state

Imagine that the counter actor crashes after processing several increments.

Design a recovery strategy.

Consider:

- storing the counter in a database;
- periodically saving snapshots;
- replaying an operation log;
- restarting with a default value.

Explain which approach is appropriate for a counter and why.

### Exercise 6 — Compare a mutex and an actor

Implement the same counter using:

1. `Arc<Mutex<u64>>`;
2. an actor that owns the counter.

Compare:

- implementation complexity;
- state ownership;
- contention;
- operation ordering;
- failure handling;
- performance considerations.

Explain which design you would choose for a simple counter and which you would choose for a more complex stateful component.

### Exercise 7 — Design an account protocol

Create an account actor that supports:

- deposits;
- withdrawals;
- balance queries;
- shutdown.

Define the message enum and response types.

Consider invalid amounts, insufficient funds, and balance overflow.

### Exercise 8 — Multiple actors

Design a system with one actor per customer account.

Explain:

- how requests are routed to the correct actor;
- how account state is isolated;
- how an operation involving two accounts would work;
- what happens if one actor fails during a transfer.

### Exercise 9 — Actor or thread pool?

A system needs to process thousands of independent image-resizing tasks and also maintain a stateful connection manager.

Decide which parts should use a thread pool and which should use an actor.

Explain why the two designs are not interchangeable.

### Exercise 10 — Distributed actors

Imagine moving the account actor to another process.

List the new concerns introduced by network communication.

Include message serialization, delivery guarantees, retries, duplicate handling, connection failures, and protocol versioning.

---

## Chapter summary

Message passing allows components to communicate through owned values instead of directly sharing mutable state.

The actor model builds on this idea by giving each actor exclusive ownership of its internal state and exposing a message protocol through which other components can interact with it.

Rust's channels and threads provide useful building blocks:

- `std::sync::mpsc::channel()` creates an unbounded channel;
- `std::sync::mpsc::sync_channel()` creates a bounded synchronous channel;
- `Sender` transfers messages to a receiver;
- `JoinHandle` provides a way to observe and join a spawned thread;
- `Send` describes whether ownership can safely move between threads.

However, channels alone do not provide a complete actor runtime. Message protocols, state invariants, backpressure, shutdown, failure handling, supervision, and recovery remain architectural responsibilities.

Actors are useful when a component's state has a clear owner and its operations benefit from a controlled message protocol. For smaller shared-state problems, a mutex may remain the simpler and more appropriate solution.

The central design principle is:

**Give mutable state a clear owner, and make other components interact with that owner through an explicit protocol.**