

# Chapter 17

# Facade: Designing a Useful System Boundary

## Learning objectives

By the end of this chapter, you should be able to:

- identify low-level subsystems that callers should not have to coordinate;
- design a task-oriented facade around a meaningful application operation;
- distinguish a facade from a collection of convenience methods;
- preserve domain validation and error information across subsystem boundaries;
- understand how a facade relates to application services, domain logic, and infrastructure;
- reason about partial failures when coordinating external systems;
- expose stable public APIs through Rust modules;
- decide when a facade simplifies a system and when it merely adds another unnecessary layer.

## 1. The problem: callers know too much

Imagine an e-commerce application with several independent subsystems:

- an inventory service;
- a payment provider;
- an order repository;
- an event publisher;
- a notification service.

A customer wants to purchase a product. From the customer's perspective, this is one operation: complete checkout.

Internally, however, several operations must happen:

1. Validate the requested product and quantity.
2. Reserve the inventory.
3. Charge the payment method.
4. Create the order.
5. Publish an order-created event.
6. Send a receipt.

A naive controller might coordinate all of these operations directly:

```rust
fn checkout(
    sku: &str,
    cents: u64,
    inventory: &mut InventoryService,
    payments: &mut PaymentService,
    orders: &mut OrderRepository,
    events: &mut EventPublisher,
    notifications: &mut NotificationService,
) -> Result<u64, String> {
    inventory.reserve(sku)
        .map_err(|e| format!("Inventory error: {e}"))?;

    payments.charge(cents)
        .map_err(|e| format!("Payment error: {e}"))?;

    let order_id = orders.create(sku)
        .map_err(|e| format!("Order error: {e}"))?;

    events.publish(order_id)
        .map_err(|e| format!("Event error: {e}"))?;

    notifications.send_receipt(order_id)
        .map_err(|e| format!("Notification error: {e}"))?;

    Ok(order_id)
}
```

This function has several problems.

**The caller coordinates too many details.** It must know the correct sequence of subsystem operations.

**The caller knows too much about infrastructure.** It needs to understand inventory, payment, persistence, event publishing, and notification interfaces.

**Error handling becomes repetitive.** Every controller may map subsystem errors differently.

**Changes propagate to callers.** If checkout gains a fraud check or changes the order of operations, every caller implementing the workflow may need modification.

The underlying problem is not that these subsystems exist. Each subsystem has a legitimate responsibility. The problem is that every caller must understand how to coordinate them.

We need a boundary that presents a meaningful operation while hiding the internal choreography.

That is the purpose of the Facade pattern.

## 2. Understanding the Facade pattern

A facade provides a simplified interface to a more complex subsystem.

Instead of requiring callers to interact with several components independently, it exposes a smaller set of operations that represent useful tasks.

Conceptually:

```text
             Application Controller
                      |
                      v
                Checkout Facade
                      |
          +-----------+-----------+
          |           |           |
          v           v           v
       Inventory   Payments     Orders
          |           |           |
          +-----------+-----------+
                      |
                      v
             Other infrastructure
```

The controller knows how to request checkout. The facade knows which application components participate in that operation.

The facade does not necessarily replace those components. They can remain independent and reusable. It provides a convenient boundary through which callers access their combined capabilities.

### The essential distinction

A facade does not simply expose fewer methods. It exposes a more meaningful level of abstraction.

Compare:

```rust
facade.reserve_inventory(sku)?;
facade.charge_payment(cents)?;
facade.create_order(sku)?;
```

with:

```rust
facade.complete_checkout(sku, cents)?;
```

The first interface still requires the caller to understand the workflow. It merely relocates the individual methods.

The second expresses the actual task.

A useful facade hides coordination details, not just implementation details.

## 3. Designing a checkout facade

Let's revisit the checkout example.

We can represent the subsystem contracts separately:

```rust
#[derive(Debug)]
enum CheckoutError {
    Inventory,
    Payment,
    Persistence,
}

trait Inventory {
    fn reserve(&mut self, sku: &str) -> Result<(), CheckoutError>;
}

trait Payments {
    fn charge(&mut self, cents: u64) -> Result<(), CheckoutError>;
}

trait Orders {
    fn create(&mut self, sku: &str) -> Result<u64, CheckoutError>;
}
```

Each trait represents a separate capability.

The facade coordinates them:

```rust
struct Checkout<I, P, O> {
    inventory: I,
    payments: P,
    orders: O,
}

impl<I, P, O> Checkout<I, P, O>
where
    I: Inventory,
    P: Payments,
    O: Orders,
{
    fn complete(
        &mut self,
        sku: &str,
        cents: u64,
    ) -> Result<u64, CheckoutError> {
        self.inventory.reserve(sku)?;
        self.payments.charge(cents)?;
        self.orders.create(sku)
    }
}
```

The public operation is `complete()`.

The caller does not need to know which subsystem reserves inventory or creates the order. It only needs to provide the information required by the checkout operation.

This is the original chapter's central example, retained and expanded.

### 3.1 Why use separate traits?

The traits describe the capabilities that the checkout workflow requires.

They also make the implementation replaceable.

For example, a test can provide:

- an inventory implementation that always succeeds;
- a payment implementation that deliberately fails;
- an order repository that returns a predictable identifier.

The checkout workflow can then be tested without connecting to a real payment provider or database.

This is another application of dependency inversion and dependency injection, discussed in earlier chapters.

The facade does not need to own the concrete infrastructure design. It depends on the capabilities required by the workflow.

### 3.2 What belongs inside the facade?

A facade should coordinate the operation, but it should not automatically absorb every responsibility involved in it.

For checkout, these concerns are different:

| Responsibility | Appropriate owner |
|---|---|
| Determine whether a product can be purchased | Domain or inventory rules |
| Validate a payment request | Payment subsystem or domain policy |
| Execute the checkout workflow | Application service/facade |
| Persist an order | Order repository |
| Communicate with a payment provider | Payment infrastructure |
| Format an HTTP response | Controller or presentation layer |

The facade may invoke validation and persistence operations, but that does not mean it should implement every rule itself.

For example, a controller should not decide whether an inventory reservation is valid. Equally, a facade should not become responsible for formatting HTML or constructing HTTP response bodies.

A good boundary coordinates responsibilities without absorbing them.

## 4. A facade is not a bag of methods

Consider an account-management system.

It has several lower-level capabilities:

- creating accounts;
- updating account details;
- changing account status;
- reading account balances;
- closing accounts;
- managing account permissions.

A facade might expose:

```rust
trait AccountFacade {
    fn open_account(
        &mut self,
        owner: &str,
    ) -> Result<u64, &'static str>;

    fn close_account(
        &mut self,
        id: u64,
    ) -> Result<(), &'static str>;
}
```

These operations describe useful tasks.

A poor alternative would be to expose every method of every underlying component:

```rust
trait AccountFacade {
    fn insert_account(&mut self, owner: &str);
    fn update_account(&mut self, id: u64);
    fn delete_account(&mut self, id: u64);
    fn find_account(&self, id: u64);
    fn update_balance(&mut self, id: u64);
    fn save_transaction(&mut self, id: u64);
    fn update_permissions(&mut self, id: u64);
}
```

This interface does not meaningfully simplify the system. It exposes the same low-level operations through another name.

A facade should be designed around what its callers are trying to accomplish.

### 4.1 A facade should not eliminate domain responsibilities

Suppose an account cannot be closed while it has an outstanding balance.

The facade may coordinate the closure process, but the invariant must still be enforced by the appropriate domain model or domain service.

A facade is not a way to bypass encapsulation.

It should make valid operations easier to perform, not make invalid operations easier to express.

### 4.2 Avoid exposing every subsystem parameter

A facade can also become too complicated when it requires callers to provide every low-level detail.

For example:

```rust
fn complete_checkout(
    sku: &str,
    cents: u64,
    warehouse_id: u64,
    payment_provider_id: u64,
    database_connection: &mut DatabaseConnection,
    event_topic: &str,
    notification_template: &str,
) -> Result<u64, String>;
```

This interface has not really hidden the subsystem structure. It has simply moved the complexity into the method signature.

Some configuration may legitimately belong to the operation, but infrastructure wiring should generally be handled during application construction rather than supplied by every caller.

The design question is:

**What information does the caller need to provide to request this operation, and what information should remain an implementation detail?**

## 5. Partial failure: simplifying access does not create atomicity

One of the most important limitations of a facade appears when it coordinates external operations.

Return to checkout:

```text
1. Reserve inventory
2. Charge payment
3. Create order
4. Publish event
5. Send receipt
```

What happens if step three fails?

Inventory may already be reserved, and payment may already have succeeded.

What happens if step four fails?

The order may already exist, but the event may not have been published.

The facade has simplified the caller's interface, but it has not made the entire workflow transactional.

### 5.1 Why ordinary function sequencing is insufficient

The original chapter includes this simplified example:

```rust
fn reserve_then_charge<R: FnMut(), C: FnMut()>(
    mut reserve: R,
    mut charge: C,
) {
    reserve();
    charge();
}
```

It demonstrates that a facade can sequence operations represented by separate functions.

However, it does not model failure:

- neither operation returns a `Result`;
- the second operation always runs if execution reaches it;
- there is no compensation;
- there is no persistent record of partial completion.

It is useful as a tiny illustration of coordination, but it is not a production workflow.

A more explicit example would be:

```rust
fn reserve_then_charge<R, C>(
    mut reserve: R,
    mut charge: C,
) -> Result<(), &'static str>
where
    R: FnMut() -> Result<(), &'static str>,
    C: FnMut() -> Result<(), &'static str>,
{
    reserve()?;
    charge()?;

    Ok(())
}
```

This version stops when an operation fails.

But it still has a major limitation: if `reserve()` succeeds and `charge()` fails, the reservation remains.

The `?` operator propagates errors. It does not undo completed operations.

### 5.2 Compensation

One possible response is to perform a compensating action.

For example:

```text
Reserve inventory
       |
       v
Charge payment
       |
       +---- failure
       |
       v
Release inventory reservation
```

A compensation attempts to counteract an earlier successful operation.

However, compensation is not the same as a database rollback.

A released reservation may not restore the exact previous state. A payment refund may take time. A notification that has already been delivered cannot be recalled.

Compensation is a business operation with its own failure conditions.

### 5.3 Explicit workflow states

For more complex operations, represent the workflow's progress explicitly.

A checkout might move through states such as:

```text
Created
   |
   v
InventoryReserved
   |
   v
PaymentAuthorized
   |
   v
OrderConfirmed
   |
   v
Completed
```

Failure may move it into a recovery state:

```text
PaymentAuthorized
        |
        v
OrderCreationFailed
        |
        v
CompensationPending
        |
        v
Compensated
```

This makes partial completion visible instead of pretending that the entire operation either succeeded or failed as one indivisible action.

A facade can initiate and coordinate this workflow, but the state transitions and recovery rules need to be designed explicitly.

### 5.4 Sagas and idempotency

Real distributed systems commonly use patterns and techniques such as:

- **Sagas:** a sequence of local transactions with compensating actions.
- **Idempotency:** ensuring repeated requests do not accidentally perform the same logical operation multiple times.
- **Outbox patterns:** recording an event alongside a local database transaction so it can be published reliably.
- **Pending states:** representing work that has started but has not yet reached a final outcome.
- **Retries:** repeating eligible operations under a controlled policy.

These are not automatic features of the Facade pattern.

A facade can provide a useful entry point into such a workflow, but it cannot promise atomicity across independent databases, services, or external providers.

This distinction is essential: a simpler interface does not mean a simpler failure model.

## 6. Facades at different architectural levels

The pattern is not limited to a class that wraps several objects.

A facade can exist at different levels of a Rust application.

### 6.1 Object-level facade

An object-level facade coordinates several components through a single service.

```rust
struct DocumentService<V, S, N> {
    validator: V,
    storage: S,
    notifier: N,
}
```

A public method might validate, store, and notify:

```rust
impl<V, S, N> DocumentService<V, S, N>
where
    V: DocumentValidator,
    S: DocumentStorage,
    N: DocumentNotifier,
{
    fn publish(
        &mut self,
        document: &str,
    ) -> Result<u64, PublishError> {
        self.validator.validate(document)?;

        let id = self.storage.store(document)?;

        self.notifier.notify(id)?;

        Ok(id)
    }
}
```

The caller requests publication without coordinating the three dependencies itself.

This is a simplified illustration. As with checkout, a production implementation must define what happens if notification fails after storage succeeds.

### 6.2 Module-level facade

Rust modules provide another natural place for a facade.

A module can expose a small public API while keeping its internal functions private.

```rust
pub mod documents {
    pub fn publish_document(
        document: &str,
    ) -> Result<u64, &'static str> {
        validate(document)?;

        let id = store(document)?;

        notify(id);

        Ok(id)
    }

    fn validate(_: &str) -> Result<(), &'static str> {
        Ok(())
    }

    fn store(_: &str) -> Result<u64, &'static str> {
        Ok(42)
    }

    fn notify(_: u64) {}
}
```

A caller can use:

```rust
documents::publish_document("Design document")?;
```

It does not need access to the internal validation, storage, or notification functions.

The module's public API acts as a facade.

### 6.3 Why this is useful in Rust

Rust's module system supports controlled visibility:

- `pub` exposes an item publicly;
- private items remain accessible only within their permitted module scope;
- `pub(crate)` exposes an item within the current crate;
- `pub(super)` exposes an item to the parent module.

This lets a library or application expose a stable entry point while changing its internal organization.

For example, the internal implementation might evolve from:

```text
documents/
    mod.rs
    validation.rs
    storage.rs
    notification.rs
```

to a more elaborate structure with additional internal modules.

As long as the public facade remains compatible, callers do not need to understand those internal changes.

This is a powerful form of information hiding.

### 6.4 A module is not automatically a facade

Simply placing functions in a top-level module does not make that module a useful facade.

The public interface must still represent a meaningful boundary.

A module that exposes every low-level operation from every internal component has not necessarily simplified anything.

The quality of the facade depends on its API design, not its file location.

## 7. Facade and application services

In layered applications and domain-driven designs, the responsibilities of a facade often overlap with those of an application service.

An application service coordinates a use case. It may:

- receive a request from a controller;
- load domain objects;
- invoke domain operations;
- coordinate repositories;
- manage transaction boundaries;
- publish events;
- return a result to the caller.

A facade can provide this same kind of task-oriented boundary.

The terminology depends on architectural context:

- **Facade** emphasises simplifying access to a complex subsystem.
- **Application service** emphasises coordinating an application use case.
- **Domain service** represents domain logic that does not naturally belong to one domain entity or value object.

These concepts are related, but they are not identical.

A class named `CheckoutFacade` may also function as an application service. That does not mean every application service should be called a facade.

Use terminology that communicates the component's responsibility.

### 7.1 Avoid creating a facade around an already simple service

Suppose an existing service already provides:

```rust
struct UserService;

impl UserService {
    fn find_user(&self, id: u64) -> Option<String> {
        // ...
        None
    }
}
```

Creating another type that does nothing except forward the call:

```rust
struct UserFacade {
    service: UserService,
}

impl UserFacade {
    fn find_user(&self, id: u64) -> Option<String> {
        self.service.find_user(id)
    }
}
```

does not automatically improve the architecture.

There is no meaningful simplification, coordination, or new boundary.

The facade adds indirection without adding value.

A wrapper is justified when it creates a useful abstraction, not merely because the pattern exists.

## 8. Facade versus related patterns

Several patterns can appear similar because they all involve composition or a simplified interface.

Their intentions are different.

| Pattern | Main intention | Typical example |
|---|---|---|
| Facade | Simplify access to a subsystem | One checkout operation coordinating inventory, payment, and orders |
| Adapter | Translate an incompatible interface | Make a legacy storage API satisfy a new repository trait |
| Decorator | Add behavior around an existing component | Add logging or caching to a data source |
| Proxy | Control access to another component | Check authorization before forwarding a request |
| Mediator | Centralize communication among collaborating components | Coordinate interactions among UI controls or workflow participants |

A checkout facade does not necessarily replace the inventory, payment, and order components. It provides a convenient operation that coordinates them.

An Adapter would instead translate one subsystem's interface into the interface expected by another component.

A Decorator would wrap an individual component to add behavior while preserving its interface.

A Proxy would mediate access to a component.

A Mediator would focus on managing communication among participating components rather than simply exposing a task-oriented subsystem boundary.

### A practical distinction

Ask what problem the new component is solving:

- Does the caller need a simpler way to perform a complete task? Consider Facade.
- Do two interfaces disagree? Consider Adapter.
- Does an existing component need optional additional behavior? Consider Decorator.
- Should access to a component be controlled? Consider Proxy.
- Are several components communicating through a central coordinator? Consider Mediator.

The implementation may share structural similarities, but the design intention determines the useful abstraction.

## 9. Testing a facade

Because a facade coordinates several components, testing should verify the workflow as well as its individual dependencies.

For checkout, useful tests include:

1. Inventory reservation happens before payment.
2. Payment failure prevents order creation.
3. Successful payment allows order creation.
4. Order creation failure is reported correctly.
5. Partial completion is represented or recovered according to the workflow's policy.
6. External events are not published before the order reaches the required state.

The traits from the checkout example make it possible to provide fake implementations.

A fake inventory component can record whether `reserve()` was called. A fake payment component can return a controlled error. A fake order repository can return a predictable identifier.

This makes it possible to verify orchestration without contacting external systems.

### Test the public contract, not private choreography alone

The facade's main promise is that callers can request a complete operation through a stable interface.

Tests should therefore verify externally meaningful outcomes:

- Was checkout completed?
- Was the correct error returned?
- Was a partial state recorded?
- Was a required compensation attempted?
- Could the caller distinguish failure from success?

Internal call order matters when it is part of the workflow's correctness, but the facade should not expose implementation details merely to make testing convenient.

## 10. When to use Facade

A facade is useful when:

- callers must coordinate several subsystems to complete one task;
- the same orchestration is repeated in multiple places;
- low-level subsystem interfaces are too complicated for ordinary callers;
- you want to provide a stable public API over changing internal modules;
- subsystem-specific error handling should be mapped at a meaningful application boundary;
- the system has a clear operation that can be expressed at a higher level.

Typical examples include:

- checkout and order placement;
- document publication;
- account opening and closure;
- video transcoding;
- application startup and shutdown;
- report generation;
- library management workflows;
- deployment orchestration.

## 11. When not to use Facade

A facade is unnecessary when:

- the underlying subsystem is already simple;
- there is only one operation and no meaningful coordination;
- the wrapper only forwards methods;
- callers genuinely need the lower-level capabilities independently;
- the facade becomes a giant component that owns unrelated business rules;
- the abstraction hides important failure states;
- a better existing application service already provides the required boundary.

Do not create a facade simply to make the architecture look more structured.

The additional layer should reduce coupling or simplify a real interaction.

## 12. Common mistakes

### 1. Exposing every subsystem operation

A facade should provide task-oriented operations, not a copy of every method available in the underlying components.

### 2. Creating a facade around an already-coordinated object

If an existing service already provides the correct boundary, wrapping it without adding meaningful behavior only increases indirection.

### 3. Hiding partial failures

Returning a simple `Ok` after only some operations have completed misrepresents the system's state.

A facade must report meaningful outcomes and support recovery where necessary.

### 4. Confusing coordination with business policy

The facade can coordinate operations, but domain invariants should remain enforced by the appropriate domain components.

### 5. Mixing presentation responsibilities into the facade

Parsing HTTP requests, formatting HTML, or constructing UI messages generally belongs to presentation-layer components, not a subsystem facade.

### 6. Exposing infrastructure wiring to callers

Database connections, event topics, and provider-specific configuration should not automatically become parameters of every high-level operation.

### 7. Assuming a facade makes operations atomic

A facade can sequence independent operations. It cannot automatically roll them back or guarantee distributed consistency.

## 13. Exercises

1. Build a video-transcoding facade over separate validation, encoding, storage, and notification components. Expose one task-oriented operation.

2. Define the failure states for a checkout workflow. Explain what happens when payment succeeds but order persistence fails.

3. Compare a Rust module function facade with a service struct. Identify when each approach is appropriate.

4. Identify low-level methods in a library-management system that should remain private behind a public facade.

5. Write tests that verify subsystem ordering in a checkout workflow.

6. Design an account-opening facade. Identify which rules belong to the domain model and which responsibilities belong to the facade.

7. A facade exposes twenty methods that directly forward calls to an underlying repository. Evaluate whether it provides a useful abstraction.

8. Explain why a facade cannot guarantee atomicity when coordinating two independent external services.

9. Design a document-publication workflow that records a pending state if notification fails after persistence succeeds.

10. Compare Facade, Adapter, Decorator, and Proxy using one realistic storage-system example.

## Chapter summary

Facade provides a simplified interface to a complex subsystem.

Instead of requiring callers to understand and coordinate several lower-level components, it exposes meaningful, task-oriented operations. A checkout facade, for example, can coordinate inventory reservation, payment, and order creation through a single `complete()` operation.

A useful facade hides subsystem choreography without taking ownership of every underlying responsibility. Domain rules, persistence, infrastructure communication, and presentation should remain separated according to their roles.

In Rust, a facade can be implemented as a struct that coordinates injected dependencies or as a module that exposes a small public API while keeping internal functions private.

The pattern has an important limitation: simplifying access does not make independent operations atomic. Partial failures, compensation, workflow states, idempotency, and distributed consistency must still be designed explicitly.

The central lesson is that a facade should provide a useful system boundary. It should reduce the knowledge and coordination required of callers while preserving the complexity that the system genuinely needs to manage.

## Further reading

- [The Rust Book — Modules](https://doc.rust-lang.org/book/ch07-02-defining-modules-to-control-scope-and-privacy.html)
- [The Rust Reference — Visibility and Privacy](https://doc.rust-lang.org/reference/visibility-and-privacy.html)
- [The Rust Book — Traits](https://doc.rust-lang.org/book/ch10-02-traits.html)
- *Patterns of Enterprise Application Architecture* — Martin Fowler.
- *Domain-Driven Design: Tackling Complexity in the Heart of Software* — Eric Evans.
- *Design Patterns: Elements of Reusable Object-Oriented Software* — Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides.

