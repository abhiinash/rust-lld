
# Chapter 32

# Event-Driven Architecture

## Learning objectives

By the end of this chapter, you should be able to:

- distinguish commands, events, and queries;
- understand how event-driven architecture decouples application components;
- define in-memory and durable event delivery;
- design stable event contracts and evolve event schemas;
- understand at-most-once, at-least-once, and exactly-once delivery claims;
- handle duplicate events through idempotent consumers;
- reason about event ordering and consistency;
- understand the transactional outbox pattern;
- avoid using event buses as hidden dependencies;
- distinguish event-driven architecture from message passing and actor-based design.

## 1. The order that triggers unrelated work

Imagine an e-commerce application.

A customer places an order, and the application must perform several operations:

1. Update inventory.
2. Generate an invoice.
3. Send a confirmation notification.
4. Update analytics.

A straightforward implementation might look like this:

```rust
struct OrderService {
    inventory: InventoryService,
    invoicing: InvoiceService,
    notifications: NotificationService,
    analytics: AnalyticsService,
}

impl OrderService {
    fn complete(&self, order_id: u64) {
        self.inventory.reserve(order_id);
        self.invoicing.create_invoice(order_id);
        self.notifications.send_confirmation(order_id);
        self.analytics.record_order(order_id);
    }
}
```

This approach works, but it introduces several architectural problems.

The order service knows about every subsystem that needs to react to order completion.

If a new requirement appears, such as sending an order to a warehouse system, the order service must change again.

There is also a failure problem.

Suppose inventory reservation succeeds, invoice generation succeeds, but the notification service is unavailable.

Should the order completion operation fail because an email could not be sent?

Should the application retry the entire workflow? If it does, could it reserve inventory twice or create duplicate invoices?

The order service is coordinating operations that have different responsibilities and failure characteristics.

We need a way to communicate that an important business event has occurred without requiring the component responsible for that event to know every interested subsystem.

This is the central idea behind Event-Driven Architecture.

## 2. Understanding Event-Driven Architecture

**Event-Driven Architecture (EDA) is an architectural approach in which components communicate by producing and consuming events.**

An event represents something that has happened.

For example:

- An order was placed.
- A payment was authorized.
- An invoice was generated.
- A user registered.
- A shipment was dispatched.
- An account was suspended.

The component responsible for an operation publishes an event after the relevant state change.

Other components subscribe to or consume that event and perform their own responsibilities.

Consider the order example:

```text
                  Order Service
                       |
                       |
                       v
                OrderCompleted
                       |
                 Event Delivery
                       |
          +------------+------------+
          |            |            |
          v            v            v
      Inventory     Invoicing   Notifications
       Service       Service      Service
```

The order service does not need to know the internal implementation of these consumers.

It publishes the fact that an order has been completed.

Each interested component decides what that fact means for its own responsibilities.

For example:

- Inventory updates its records.
- Invoicing creates an invoice.
- Notifications sends a confirmation.
- Analytics records the completed order.

A new consumer can be introduced without adding another direct dependency to the order service.

### The key architectural shift

In direct communication:

```text
OrderService → InventoryService
OrderService → InvoiceService
OrderService → NotificationService
OrderService → AnalyticsService
```

In event-driven communication:

```text
OrderService
     |
     v
OrderCompleted
     |
     v
Event Delivery
     |
     +---- InventoryService
     |
     +---- InvoiceService
     |
     +---- NotificationService
     |
     +---- AnalyticsService
```

The event becomes the communication boundary.

However, decoupling does not mean that the components have no dependencies at all. Consumers still depend on the event contract, and the publisher and delivery infrastructure must agree on how events are represented and delivered.

The dependency has changed shape rather than disappeared.

## 3. Commands, events, and queries

Before implementing an event-driven system, we need to distinguish three important concepts: commands, events, and queries.

They can all be represented as data structures, but their meanings are different.

### Commands

A command expresses an intention or request to perform an operation.

Examples:

- `PlaceOrder`
- `CancelOrder`
- `ReserveInventory`
- `GenerateInvoice`

A command asks a component to do something.

It may succeed or fail.

```rust
struct PlaceOrder {
    customer_id: u64,
    product_id: u64,
    quantity: u32,
}
```

The command does not mean that an order has already been placed.

It represents a request to place one.

### Events

An event represents a fact about something that has already happened.

Examples:

- `OrderPlaced`
- `OrderCancelled`
- `InventoryReserved`
- `InvoiceGenerated`

An event is not a request to perform an operation. It records a state change or significant occurrence.

```rust
struct OrderPlaced {
    order_id: u64,
    customer_id: u64,
}
```

The event communicates that the order has been placed.

### Queries

A query requests information without intending to change application state.

Examples:

- `GetOrder`
- `GetCustomer`
- `GetInventoryAvailability`

A query asks for data.

```rust
struct GetOrder {
    order_id: u64,
}
```

### Comparison

| Concept | Meaning | Example |
|---|---|---|
| Command | Request an operation | `PlaceOrder` |
| Event | Fact that something happened | `OrderPlaced` |
| Query | Request information | `GetOrder` |

A useful way to remember the distinction:

- Commands use imperative language: *do this*.
- Events use past-tense language: *this happened*.
- Queries ask questions: *what is the current state?*

This distinction is important because consumers should not interpret an event as an instruction to repeat the original operation.

For example, receiving `OrderPlaced` should not mean placing the order again. It means responding to the fact that the order was placed.

## 4. Implementing a simple event publisher in Rust

Let's implement a small version of the original order example.

First, define the event:

```rust
#[derive(Clone, Debug)]
struct OrderCompleted {
    order_id: u64,
    total_cents: u64,
}
```

The event contains information about the completed order.

Now define an interface for publishing it:

```rust
trait OrderEvents {
    fn published(&self, event: &OrderCompleted);
}
```

The order service depends on this interface:

```rust
struct OrderService<E> {
    events: E,
}

impl<E: OrderEvents> OrderService<E> {
    fn complete(&self, order_id: u64, total_cents: u64) {
        let event = OrderCompleted {
            order_id,
            total_cents,
        };

        self.events.published(&event);
    }
}
```

The service creates the event and passes it to its publisher.

A simple in-memory implementation can print the event:

```rust
struct EventBus;

impl OrderEvents for EventBus {
    fn published(&self, event: &OrderCompleted) {
        println!("event {:?}", event);
    }
}
```

The application can assemble the service:

```rust
fn main() {
    let service = OrderService {
        events: EventBus,
    };

    service.complete(7, 4_995);
}
```

This demonstrates the separation between the event-producing component and the publishing interface.

However, there is an important limitation.

The implementation only prints the event. It does not provide:

- durable storage;
- independent subscribers;
- retry handling;
- acknowledgement;
- delivery guarantees;
- protection against process failure.

It is a useful domain-event example, but it is not durable event-driven integration.

That distinction is essential.

## 5. Domain events and integration events

Not every event has to leave the component or application that produced it.

Two useful categories are domain events and integration events.

### Domain events

A domain event represents an important occurrence within a business domain.

For example:

```rust
struct OrderCompleted {
    order_id: u64,
    total_cents: u64,
}
```

A domain event can be used to coordinate behavior inside an application.

It might be handled by another application service or by a component within the same process.

Domain events help express meaningful business occurrences.

### Integration events

An integration event communicates a business occurrence across an application or service boundary.

For example, an order service might publish:

```rust
struct OrderCompletedV1 {
    event_id: String,
    order_id: u64,
    total_cents: u64,
}
```

A separate invoicing service receives the event through a message broker or another delivery mechanism.

Integration events require additional considerations:

- stable serialization;
- schema versioning;
- delivery guarantees;
- retries;
- duplicate handling;
- compatibility between independently deployed components.

### Why distinguish them?

A domain event can be closely related to the internal domain model.

An integration event is a public communication contract.

If the internal model changes, we may not want every external consumer to change with it.

For example, the internal order representation might contain:

```rust
struct InternalOrder {
    id: u64,
    customer_id: u64,
    total_cents: u64,
    database_row_id: u64,
    internal_status_code: u8,
}
```

External consumers probably do not need every one of these fields.

An integration event should expose the information that consumers actually require, not the entire internal representation.

This creates a boundary between internal implementation details and external contracts.

## 6. Designing an event contract

An event contract defines the structure and meaning of an event.

Once other components depend on it, changing that contract becomes an architectural decision.

Consider:

```rust
#[derive(Debug, Clone)]
struct InvoiceRequestedV1 {
    order_id: u64,
}
```

This is a simple event.

However, a production event usually needs additional metadata.

A more complete representation might be:

```rust
#[derive(Debug, Clone)]
struct InvoiceRequested {
    event_id: String,
    event_version: u32,
    order_id: u64,
    occurred_at: String,
}
```

Each field has a purpose:

| Field | Purpose |
|---|---|
| `event_id` | Identifies one event instance |
| `event_version` | Identifies the event schema version |
| `order_id` | Identifies the affected order |
| `occurred_at` | Records when the event occurred |

A real implementation might use a UUID for `event_id` and a structured timestamp rather than `String`.

The example keeps the representation simple so the architectural responsibilities remain clear.

### Event IDs

Two events can represent the same business entity and still be different event instances.

For example, an order might be updated multiple times.

Each event needs an identity independent of the order identifier.

An event ID allows consumers to recognize repeated delivery of the same event.

### Event versions

Event versions help consumers understand the structure they are receiving.

For example:

```rust
struct OrderCompletedV1 {
    event_id: String,
    order_id: u64,
    total_cents: u64,
}
```

A later version might add a currency:

```rust
struct OrderCompletedV2 {
    event_id: String,
    order_id: u64,
    total_cents: u64,
    currency: String,
}
```

The important question is whether existing consumers can still understand the new representation.

Adding an optional field with a safe default may be compatible with some serialization formats and consumer implementations.

Renaming a field, changing its meaning, or changing its type can break compatibility.

Versioning is not merely adding a number to a struct. It requires a deliberate compatibility strategy.

### Avoid exposing internal domain objects

Do not automatically publish an entire domain object:

```rust
struct OrderCompleted {
    order: InternalOrder,
}
```

This creates tight coupling between the event contract and the internal model.

If `InternalOrder` changes, external consumers may break.

Prefer explicit event structures containing the data consumers actually need.

### Event names should describe facts

Good event names include:

- `OrderPlaced`
- `PaymentAuthorized`
- `InvoiceGenerated`
- `ShipmentDispatched`

Avoid names that describe vague implementation actions.

An event should communicate a meaningful occurrence, not merely that some internal function executed.

## 7. Event delivery models

Publishing an event is only part of the architecture.

We must also decide how consumers receive it.

There are several delivery models.

### In-memory event delivery

An in-memory event bus distributes events inside one running process.

Conceptually:

```text
                 Publisher
                     |
                     v
                Event Bus
                     |
          +----------+----------+
          |          |          |
          v          v          v
       Handler A  Handler B  Handler C
```

This can be implemented with ordinary Rust data structures and function calls.

Advantages:

- simple implementation;
- low overhead;
- easy testing;
- no external infrastructure;
- useful for coordinating components inside one process.

Limitations:

- events disappear if the process terminates before handling them;
- consumers share the application's lifecycle;
- delivery is not automatically durable;
- a slow handler may delay publication or processing;
- handlers may fail without any persistent retry mechanism.

An in-memory event bus is suitable when losing an event during process termination is acceptable or when the event is only an internal coordination mechanism.

### Channel-based delivery

Rust channels can transfer events between threads or asynchronous tasks.

A publisher sends an event through a channel, and another component receives it.

Conceptually:

```text
Publisher
    |
    v
Channel
    |
    v
Consumer
```

Channels provide message transfer and ownership semantics.

However, an ordinary in-memory channel does not automatically provide durable delivery.

If the process terminates, queued messages are generally lost.

We will examine channels, message ownership, and actors in detail in Chapter 33.

### Durable broker-based delivery

A durable message broker stores messages so they can survive application restarts.

A simplified architecture:

```text
                 Order Service
                       |
                       v
                 Event Publisher
                       |
                       v
                 Message Broker
                       |
          +------------+------------+
          |            |            |
          v            v            v
      Inventory     Invoicing   Notifications
       Consumer      Consumer     Consumer
```

Examples of technologies used for event and message delivery include:

- <Entity value="Apache Kafka" category="software" disambig="Distributed event streaming platform"/>.
- <Entity value="RabbitMQ" category="software" disambig="Message broker"/>.
- <Entity value="NATS" category="software" disambig="Messaging system"/>.
- <Entity value="Redis Streams" category="software" disambig="Append-only stream data structure in Redis"/>.

These systems provide different delivery, persistence, ordering, and scaling models.

They should not be treated as interchangeable.

Choosing a broker requires understanding the actual requirements rather than simply selecting a popular technology.

## 8. The reliability problem: publishing after a database transaction

One of the most important problems in event-driven architecture is coordinating database changes with event publication.

Imagine an order service that performs these operations:

1. Save the completed order to the database.
2. Publish `OrderCompleted` to a message broker.

Consider what happens if the database operation succeeds but publishing fails.

```text
Save order
    |
    v
Database commit succeeds
    |
    v
Publish event
    |
    v
Broker unavailable
```

The order is completed, but consumers never receive the event.

The system has inconsistent information:

- The order service believes the order is complete.
- The invoicing service never receives the event.
- Inventory or notification processing may never happen.

Now consider the opposite ordering:

1. Publish the event.
2. Save the order.

If publication succeeds but the database transaction fails, consumers may react to an order that was never successfully completed.

This is a dual-write problem.

Two independent systems must be updated consistently, but there is no automatic atomic transaction spanning both.

### The transactional outbox pattern

The Transactional Outbox pattern addresses this problem by storing the event in the same database transaction as the business change.

Instead of directly publishing to the broker, the application writes an event record into an outbox table.

Conceptually:

```text
             Complete Order
                   |
                   v
             Database Transaction
                   |
          +--------+--------+
          |                 |
          v                 v
      Save Order       Save Outbox Event
          |                 |
          +--------+--------+
                   |
                   v
              Commit
                   |
                   v
             Outbox Worker
                   |
                   v
             Message Broker
                   |
                   v
               Consumers
```

The important property is that the order and its corresponding outbox event are committed together.

If the transaction fails, neither change is committed.

If the transaction succeeds, the event record is available for later publication.

An independent worker reads unpublished outbox records and sends them to the broker.

### Why this works

The database transaction protects the relationship between the business change and the event record.

The worker can retry publication if the broker is temporarily unavailable.

For example:

```text
Outbox record created
        |
        v
Attempt publication
        |
        +---- Success
        |       |
        |       v
        |   Mark as published
        |
        +---- Failure
                |
                v
           Retry later
```

The outbox does not automatically guarantee exactly-once delivery.

A worker may publish an event successfully and crash before marking the outbox record as published.

When it restarts, it may publish the same event again.

Consumers must still handle duplicates.

The outbox solves the database-to-broker dual-write problem. It does not remove the need for idempotency.

## 9. Delivery guarantees

Event systems need clearly defined delivery guarantees.

Three common terms are at-most-once, at-least-once, and exactly-once delivery.

### At-most-once delivery

An event is delivered zero or one time.

The consumer will not receive duplicate deliveries through that delivery mechanism, but an event can be lost.

```text
Publisher
    |
    v
Delivery attempt
    |
    +---- Received
    |
    +---- Lost
```

This can be acceptable for noncritical information such as some telemetry or disposable notifications.

It is usually unsuitable for operations that must not be missed.

### At-least-once delivery

The system retries until delivery is acknowledged according to its protocol.

The event should eventually be delivered, assuming the system and consumer recover and retries continue.

However, duplicate deliveries are possible.

```text
Publisher
    |
    v
Event delivered
    |
    v
Consumer processes event
    |
    v
Acknowledgement lost
    |
    v
Publisher retries
    |
    v
Event delivered again
```

This is a common model in distributed systems.

It requires consumers to handle repeated delivery safely.

### Exactly-once delivery

Exactly-once processing is much harder than it sounds.

A broker may offer an exactly-once processing guarantee within a specific scope or protocol, but that does not automatically mean an external database update, payment, email, and every other side effect happen exactly once.

A consumer can perform an operation successfully and crash before acknowledging the event.

The system may then retry it.

Achieving effectively-once business effects generally requires carefully coordinated state changes, deduplication, and atomicity.

Be precise about what an exactly-once guarantee actually covers.

### Comparison

| Guarantee | Duplicate delivery | Possible event loss |
|---|---|---|
| At-most-once | No | Yes |
| At-least-once | Yes | Avoided under the delivery protocol's assumptions |
| Exactly-once | Prevented within a defined processing scope | Depends on the protocol and its guarantees |

The delivery guarantee must be understood in the context of the broker, consumer, and side effects involved.

## 10. Idempotency: handling duplicate events

An operation is **idempotent** when repeating it produces the same intended result as performing it once.

For example:

Setting an account's status to `Suspended` is naturally idempotent if repeating the operation does not create additional effects.

Incrementing a counter is not naturally idempotent:

```rust
counter += 1;
```

Executing this twice changes the result twice.

This distinction matters because at-least-once delivery can produce duplicate events.

### A simple duplicate-handling example

The original chapter introduces this idea using a `HashSet`:

```rust
fn handle_invoice(
    event: &InvoiceRequestedV1,
    seen: &mut std::collections::HashSet<u64>,
) {
    if seen.insert(event.order_id) {
        println!("create invoice {}", event.order_id);
    }
}
```

The set records which order IDs have already been processed.

If the same order event arrives again, the handler does not perform the operation a second time.

This demonstrates the basic concept, but it uses the order ID as the deduplication key.

That is only appropriate if the business rule allows one invoice request per order.

A better general approach uses the event ID:

```rust
use std::collections::HashSet;

fn handle_invoice(
    event_id: &str,
    order_id: u64,
    processed: &mut HashSet<String>,
) {
    if processed.insert(event_id.to_owned()) {
        println!("create invoice for order {order_id}");
    }
}
```

Two different events concerning the same order can have different IDs.

Using event identity avoids incorrectly treating all events for one order as duplicates.

### The limitation of in-memory deduplication

A `HashSet` in memory is not sufficient for a durable distributed consumer.

If the process restarts, the set is lost.

The same event may be processed again.

A durable consumer needs persistent deduplication.

A simplified database structure might look like:

```text
ProcessedEvents
---------------
event_id        PRIMARY KEY
processed_at
```

When a consumer receives an event:

1. Check whether its event ID has already been processed.
2. If it has, skip the business operation.
3. Otherwise, perform the business operation and record the event ID.
4. Commit the business change and processed-event record together.

The final step matters.

If the business operation succeeds but recording the event ID fails, a retry may repeat the business operation.

For effects inside one database, the operation and deduplication record can often be committed in the same transaction.

For external side effects, such as sending an email or charging a payment method, additional idempotency mechanisms may be required.

### Idempotency keys

External services sometimes support idempotency keys.

A client supplies a stable identifier for an operation.

If the same request is retried with the same key, the service can recognize it as the same logical operation rather than executing it again.

For example:

```text
Payment request
    |
    v
Idempotency key: payment-123
    |
    v
Payment provider
    |
    +---- First request: process payment
    |
    +---- Retry: return previous result
```

This is especially important for operations where repeating an action could cause financial or irreversible consequences.

The broader lesson is that retry behavior must be designed together with idempotency.

## 11. Event ordering

Events are not always independent.

Consider these events for an order:

```text
OrderPlaced
PaymentAuthorized
OrderCompleted
OrderCancelled
```

Their order can affect the meaning of the resulting state.

For example, receiving `OrderCompleted` before `PaymentAuthorized` may be invalid for a system that requires authorization before completion.

However, distributed systems do not automatically provide one global event order.

Different consumers may process events at different speeds, and network delays can change when they arrive.

### Global ordering

Global ordering means events are processed in one sequence across the entire system.

This is difficult and often expensive to provide.

It can limit concurrency and throughput.

Many applications do not need it.

### Per-entity ordering

Often, the system only needs ordering for events concerning the same entity.

For example:

- All events for order 7 should preserve their intended order.
- Events for order 8 can be processed independently.

Conceptually:

```text
Order 7:
OrderPlaced
    |
    v
PaymentAuthorized
    |
    v
OrderCompleted

Order 8:
OrderPlaced
    |
    v
PaymentAuthorized
    |
    v
OrderCompleted
```

These two order streams can progress independently.

A broker may support partitioning or routing messages using an entity key.

For example, all events for the same order can be assigned to the same partition.

However, the exact ordering guarantee depends on the broker and its configuration.

### Event sequence numbers

An event can contain a sequence number:

```rust
struct OrderEvent {
    event_id: String,
    order_id: u64,
    sequence: u64,
}
```

A consumer can compare the sequence with the last processed sequence for that order.

This can help detect:

- duplicates;
- missing events;
- out-of-order delivery.

However, sequence numbers do not automatically repair ordering problems.

The consumer still needs a policy for delayed, missing, or invalid events.

### Document the ordering scope

An event system should explicitly document whether it guarantees:

- global ordering;
- ordering per partition;
- ordering per entity;
- no ordering guarantee.

Do not assume that events arrive in the same order in which they were created.

## 12. Event-driven systems and eventual consistency

Direct synchronous calls often allow one component to wait for another component's result.

Event-driven systems frequently work differently.

A publisher records a state change and emits an event. Consumers process it independently, sometimes after a delay.

This creates **eventual consistency**.

Eventual consistency means that different parts of the system may temporarily hold different views of the same business information, but under the system's assumptions they should converge.

For example:

```text
Order Service:
OrderCompleted
       |
       v
Event published
       |
       +---------------------+
       |                     |
       v                     v
Invoice Service        Analytics Service
       |                     |
       v                     v
Invoice created       Order recorded
```

Immediately after the event is published:

- The order service may show the order as completed.
- The invoice service may not have created the invoice yet.
- Analytics may not have updated its records.

A short delay does not necessarily mean the system is incorrect.

The consumers are processing the event asynchronously.

### Why eventual consistency matters

An application must not assume that all subscribers have finished their work when an event is published.

For example, after completing an order, the application might display:

```text
Order completed.
Invoice is being generated.
Confirmation notification is pending.
```

That is different from promising that every downstream operation has already succeeded.

### When strong consistency is necessary

Some operations require stronger guarantees.

For example, inventory reservation and payment authorization may need coordinated business rules to prevent overselling or charging an invalid order.

Not every operation should be moved into an asynchronous event consumer.

A useful architectural distinction is:

- Use synchronous coordination when the initiating operation requires an immediate result or invariant.
- Use asynchronous events when downstream work can happen independently after a meaningful state change.

Event-driven architecture does not mean eliminating all direct calls.

It means choosing communication boundaries deliberately.

## 13. Failure handling and retries

Consumers can fail for many reasons:

- database unavailability;
- network interruption;
- invalid event data;
- temporary resource exhaustion;
- unexpected application errors.

A durable event system needs a failure policy.

### Retryable failures

A temporary database outage may be worth retrying.

A network timeout may also be temporary.

The consumer can attempt processing again after a delay.

A simplified retry policy might use increasing delays:

```text
Attempt 1: immediate
Attempt 2: 1 second
Attempt 3: 2 seconds
Attempt 4: 4 seconds
Attempt 5: 8 seconds
```

This is an example of exponential backoff.

Production systems may add jitter so many consumers do not retry at exactly the same time.

### Non-retryable failures

Some failures are caused by invalid data or unsupported event versions.

Repeatedly retrying the same malformed event will not fix it.

Such events may need to be rejected, quarantined, or sent to a dead-letter mechanism.

### Dead-letter queues

A dead-letter queue stores messages that cannot be successfully processed after the configured retry policy.

Conceptually:

```text
             Consumer
                 |
                 v
           Process event
                 |
          +------+------+
          |             |
          v             v
       Success        Failure
                        |
                        v
                    Retry policy
                        |
                 +------+------+
                 |             |
                 v             v
              Retry       Retry exhausted
                               |
                               v
                         Dead-letter queue
```

A dead-letter queue helps prevent one problematic event from blocking normal processing indefinitely.

It also gives operators a place to inspect failed events and decide whether they can be repaired or safely replayed.

### Poison messages

A poison message is an event that repeatedly causes processing to fail.

For example, a consumer may crash whenever it receives a particular malformed payload.

A robust system must prevent one poison message from creating an endless retry loop that blocks unrelated work.

Retries, dead-letter handling, and observability should be designed together.

## 14. Event buses can become hidden dependencies

Event-driven architecture reduces direct coupling, but an event bus can introduce another problem if it becomes a global registry.

Consider:

```rust
struct OrderService;

impl OrderService {
    fn complete(&self, order_id: u64) {
        GLOBAL_EVENT_BUS.publish(
            OrderCompleted {
                order_id,
                total_cents: 4_995,
            }
        );
    }
}
```

The service appears to have no dependencies.

However, it secretly depends on a global event bus.

This creates several problems:

- The dependency is not visible in the type or constructor.
- Tests may need to modify global state.
- Event publication behavior is difficult to replace.
- Initialization order becomes harder to reason about.
- The service is coupled to a global registry.

Chapter 31 introduced dependency injection to make dependencies explicit.

The same principle applies here.

We can inject the publisher:

```rust
trait OrderEvents {
    fn published(&self, event: &OrderCompleted);
}

struct OrderService<E> {
    events: E,
}
```

The application supplies the event publisher during construction.

This keeps the service's communication dependency visible.

### Avoid one giant event bus

Another common mistake is creating a single global event bus through which every subsystem communicates.

This can become difficult to understand:

```text
                 Global Event Bus
                 /   |   |   |   \
                /    |   |   |    \
               v     v   v   v     v
            Orders Users Payments Inventory Reports
```

If every component publishes and subscribes to arbitrary events, the dependency graph becomes implicit.

A developer may need to search the entire codebase to understand what happens when an event is published.

Prefer explicit event contracts, clear ownership, and well-defined subscription boundaries.

## 15. Event-driven architecture versus message passing

Event-driven architecture and message passing are related, but they are not identical.

An event is a representation of something that happened.

A message is a unit of communication transferred between components.

A message can contain:

- a command;
- an event;
- a query;
- a response.

For example:

```rust
enum OrderMessage {
    CompleteOrder {
        order_id: u64,
    },

    OrderCompleted {
        order_id: u64,
        total_cents: u64,
    },
}
```

The first variant represents a request.

The second represents a fact.

Both are messages, but they have different meanings.

### Event-driven architecture

The architectural focus is on communication through events and the reactions of independent consumers.

### Message passing

The communication mechanism is the transfer of owned messages between components.

Rust channels are one way to implement message passing.

### Actor-based design

An actor owns its state and processes messages through a defined protocol.

The actor pattern is concerned with state ownership, message handling, and isolation.

Chapter 33 explores these concepts in greater detail.

A system can use all three:

- Event-driven architecture to coordinate business events.
- Message passing to transfer those events.
- Actors to encapsulate mutable consumer state.

They operate at different conceptual levels.

## 16. When to use Event-Driven Architecture

Event-driven architecture is useful when:

- multiple components need to react to the same business occurrence;
- components should not directly depend on every downstream consumer;
- downstream work can be processed asynchronously;
- new consumers should be introduced without changing publishers;
- integration between independently deployed services is required;
- the system needs a durable history or stream of business events.

Examples include:

- order processing;
- payment and billing systems;
- inventory management;
- notification systems;
- audit logging;
- analytics pipelines;
- distributed workflows;
- IoT telemetry processing.

However, it is not always the best choice.

Avoid introducing an event broker or distributed event system when:

- the application is small and a direct function call is clearer;
- the workflow requires an immediate response from every dependency;
- asynchronous processing adds unnecessary complexity;
- the system has no meaningful need for independent consumers;
- the team cannot operate and monitor the additional infrastructure.

Event-driven architecture introduces real operational responsibilities:

- delivery guarantees;
- event schema evolution;
- retries;
- deduplication;
- ordering;
- observability;
- replay and recovery;
- eventual consistency.

The benefits must justify those costs.

## 17. Common mistakes

### 1. Treating commands as events

A command requests an action. An event records something that has already happened.

Do not use the two concepts interchangeably.

### 2. Publishing events before the state change is committed

Consumers may react to a change that later fails to persist.

Use appropriate transaction boundaries and consider the transactional outbox pattern.

### 3. Assuming event publication means successful processing

Publishing an event does not mean every consumer has finished its work.

Document whether publication means accepted, persisted, delivered, or processed.

These are different guarantees.

### 4. Ignoring duplicate delivery

At-least-once delivery can produce duplicate events.

Consumers should use event identity and appropriate idempotency mechanisms.

### 5. Assuming global ordering

Distributed event systems do not automatically preserve one global sequence.

Define the ordering scope required by the business.

### 6. Publishing internal domain objects directly

This couples external consumers to internal implementation details.

Create explicit event contracts.

### 7. Using a global event bus

A global registry hides dependencies and makes the application harder to test.

Prefer explicit publisher interfaces and well-defined event boundaries.

### 8. Moving every operation into asynchronous consumers

Some operations require immediate coordination and strong invariants.

Do not introduce eventual consistency where the business requires synchronous confirmation.

### 9. Ignoring observability

An event-driven system can fail without an obvious error at the original request boundary.

Track event IDs, delivery attempts, processing failures, consumer lag, and dead-letter events.

Without observability, debugging distributed workflows becomes unnecessarily difficult.

## 18. Exercises

### Exercise 1: Define an `OrderPlaced` event and two subscribers

Create an `OrderPlaced` event containing:

- an order ID;
- a customer ID;
- a total amount.

Implement two subscribers:

1. An inventory subscriber.
2. A notification subscriber.

Explain why neither subscriber needs to be directly constructed or called by the order service.

### Exercise 2: Add event ID and version fields

Extend the event with:

- an event ID;
- a version;
- an occurrence timestamp.

Explain why event identity is different from the identity of the order itself.

Describe how versioning helps when multiple services consume an event contract.

### Exercise 3: Implement at-least-once duplicate handling

Simulate an event being delivered more than once.

Implement a consumer that recognizes previously processed event IDs.

Explain why an in-memory `HashSet` is insufficient when the consumer must survive process restarts.

Describe how persistent deduplication can be coordinated with a database transaction.

### Exercise 4: Compare event bus and channel delivery

Implement or describe two versions of an event publisher:

1. An in-memory event bus that invokes subscribers.
2. A channel-based publisher that transfers events to a consumer.

Compare:

- ownership;
- execution model;
- delivery guarantees;
- process lifecycle;
- failure handling.

Explain why an ordinary Rust channel is not automatically a durable event broker.

### Exercise 5: Explain ordering per customer versus global ordering

Imagine an application processing orders for thousands of customers.

Explain why global ordering may unnecessarily limit throughput.

Design an ordering strategy that preserves order for events belonging to the same customer while allowing independent customers to be processed concurrently.

Discuss the role of partition keys and sequence numbers.

### Exercise 6: Design a transactional outbox

Imagine an order service that saves orders to a relational database and publishes events to a message broker.

Explain how a failure between the database commit and event publication can create inconsistent state.

Design an outbox table and describe the worker that publishes its records.

Explain why the consumer must still handle duplicate events.

### Exercise 7: Classify commands, events, and queries

Classify the following:

- `CancelOrder`
- `OrderCancelled`
- `GetOrderStatus`
- `ReserveInventory`
- `InventoryReserved`
- `GetAvailableStock`

For each, explain whether it represents an intention, an occurrence, or a request for information.

### Exercise 8: Design failure handling

Imagine a consumer that generates invoices.

It receives an event but cannot connect to its database.

Design a retry policy and explain:

- which failures are retryable;
- when to stop retrying;
- what happens to a repeatedly failing event;
- how operators can inspect and recover failed messages.

## Chapter summary

Event-Driven Architecture allows components to communicate through events that represent meaningful occurrences.

Instead of requiring the publisher to know every subsystem that reacts to an operation, the publisher emits an event and independent consumers handle it.

The important design considerations include:

- commands, events, and queries;
- domain events and integration events;
- stable event contracts and versioning;
- in-memory versus durable delivery;
- at-most-once and at-least-once delivery;
- idempotent consumers and duplicate handling;
- ordering and eventual consistency;
- transactional outbox and failure recovery.

An event-driven architecture can reduce direct coupling, but it introduces delivery and operational complexity.

**The key principle: publish meaningful facts, make delivery guarantees explicit, and design consumers to handle failure and repetition safely.**
