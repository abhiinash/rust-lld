
# Chapter 31

# Dependency Injection in Rust

## Learning objectives

By the end of this chapter, you should be able to:

- construct explicit component graphs;
- understand dependency injection as a way of separating component construction from component behavior;
- use constructor injection and argument injection in Rust;
- choose between generics, closures, and trait objects;
- distinguish compile-time composition from runtime composition;
- understand ownership and lifetimes when passing dependencies between components;
- distinguish dependency injection from global state and the Service Locator pattern;
- design testable components using fake implementations;
- identify and organize the composition root;
- recognize when a dependency injection framework would add unnecessary complexity.

## 1. The service that creates its own database

Imagine building a billing application.

It contains a `BillingService` responsible for finalizing invoices. When an invoice is finalized, the service must save it to a database.

A straightforward implementation might look like this:

```rust
struct BillingService {
    database: DatabaseClient,
}

impl BillingService {
    fn new() -> Self {
        Self {
            database: DatabaseClient::connect(),
        }
    }

    fn finalize(&self, invoice_id: u64) {
        self.database.save(invoice_id);
    }
}
```

The service creates its own database client.

At first glance, this looks convenient. The caller does not need to understand how the database is configured or connected.

However, the design creates a dependency problem.

`BillingService` is responsible for finalizing invoices, but it also decides which database implementation to use and how to construct it.

This creates several difficulties:

- The service is tightly coupled to `DatabaseClient`.
- Replacing the database requires changing the service.
- Tests cannot easily substitute an in-memory database.
- Database initialization is hidden inside the service.
- Different environments may need different infrastructure implementations.

For example, production might use PostgreSQL, while tests should use an in-memory implementation.

The service should not need to know which environment it is running in to perform its core responsibility.

We want to separate two decisions:

1. What does the billing service do?
2. Which implementation should it use to perform its work?

This is the design problem addressed by **Dependency Injection**.

## 2. Understanding Dependency Injection

**Dependency Injection (DI) is a design technique in which a component receives the dependencies it needs from the outside rather than constructing or locating them internally.**

A dependency is another component, service, or resource that a component needs to perform its responsibility.

For example:

```text
BillingService
      |
      v
 InvoiceStore
      |
      v
 Database implementation
```

The billing service depends on an abstraction representing invoice storage.

It does not need to know whether the implementation uses:

- PostgreSQL;
- SQLite;
- an in-memory map;
- a remote storage service;
- a test fake.

The implementation is supplied by another part of the application.

This changes the responsibility of the service.

Instead of constructing infrastructure, it focuses on its actual business operation.

### A simple analogy

Consider a computer that requires electricity.

The computer does not construct a power station. It receives electricity through an existing power connection.

The source of electricity can change, but the computer's basic operation does not need to change.

Dependency injection applies a similar idea to software components.

A service receives the collaborators it needs. The application decides which concrete implementations to provide.

### Dependency injection is not a framework

A common misconception is that dependency injection requires a special framework, container, annotation, or runtime registry.

It does not.

In Rust, dependency injection can be implemented using ordinary:

- function parameters;
- struct fields;
- constructors;
- generics;
- traits;
- closures;
- ownership and borrowing.

A component receiving a dependency through a constructor is already using dependency injection.

The central idea is the separation of construction from behavior.

## 3. Defining a dependency through a trait

Let's redesign the billing example.

First, define an interface for invoice storage:

```rust
trait InvoiceStore {
    fn save(&mut self, id: u64) -> Result<(), &'static str>;
}
```

The trait describes what the billing service needs.

It does not specify how invoices are stored.

Now create an in-memory implementation:

```rust
use std::collections::HashMap;

struct MemoryStore {
    invoices: HashMap<u64, ()>,
}

impl MemoryStore {
    fn new() -> Self {
        Self {
            invoices: HashMap::new(),
        }
    }
}

impl InvoiceStore for MemoryStore {
    fn save(&mut self, id: u64) -> Result<(), &'static str> {
        self.invoices.insert(id, ());
        Ok(())
    }
}
```

The in-memory implementation stores invoice identifiers in a `HashMap`.

It is useful for tests and simple demonstrations.

Now define the billing service:

```rust
struct BillingService<S> {
    store: S,
}

impl<S: InvoiceStore> BillingService<S> {
    fn finalize(&mut self, invoice_id: u64) -> Result<(), &'static str> {
        if invoice_id == 0 {
            return Err("invalid invoice");
        }

        self.store.save(invoice_id)
    }
}
```

Notice the important change.

`BillingService` does not construct a database client.

It receives an implementation of `InvoiceStore`.

The service knows that its dependency can save invoices, but it does not need to know the implementation details.

We can assemble the application:

```rust
fn main() {
    let store = MemoryStore::new();

    let mut billing = BillingService {
        store,
    };

    billing.finalize(42).unwrap();
}
```

The caller constructs the storage implementation and supplies it to the service.

This is dependency injection using constructor-style ownership of a dependency through a struct field.

### What actually changed?

The original service controlled both its behavior and infrastructure construction.

The revised service controls its business policy, while the caller controls which storage implementation it receives.

```text
Before dependency injection:

BillingService
      |
      +---- creates DatabaseClient
      |
      +---- finalizes invoice


After dependency injection:

Application
      |
      +---- creates Storage implementation
      |
      +---- creates BillingService
                    |
                    +---- receives Storage
                    |
                    +---- finalizes invoice
```

The second design makes the dependency explicit.

That explicitness is valuable because the service's requirements can now be understood from its type and constructor.

## 4. Constructor injection

Constructor injection means supplying dependencies when creating a component.

In Rust, a constructor is usually an associated function such as `new`.

For example:

```rust
struct RequestContext<S, C> {
    store: S,
    clock: C,
}

trait Clock {
    fn millis(&self) -> u128;
}

struct SystemClock;

impl Clock for SystemClock {
    fn millis(&self) -> u128 {
        // Real clock implementation would obtain the current time.
        0
    }
}
```

A constructor can accept both dependencies:

```rust
impl<S, C> RequestContext<S, C> {
    fn new(store: S, clock: C) -> Self {
        Self {
            store,
            clock,
        }
    }
}
```

The application constructs the context:

```rust
let context = RequestContext::new(
    MemoryStore::new(),
    SystemClock,
);
```

The important point is that the component receives its dependencies during construction.

It does not need to search for them later.

### Why constructor injection is useful

Constructor injection makes required dependencies visible.

Consider two services:

```rust
struct ServiceA {
    store: MemoryStore,
}
```

```rust
struct ServiceB {
    store: MemoryStore,
    clock: SystemClock,
    notifier: NotificationClient,
}
```

From their structures, we can immediately see that `ServiceB` requires more collaborators.

This improves:

- readability;
- testability;
- initialization;
- dependency tracking;
- architectural understanding.

A component that cannot be constructed without its required dependencies should express those requirements in its constructor.

### Optional dependencies

Sometimes a dependency is genuinely optional.

For example, an application might support an optional audit service.

In that situation, `Option` can represent its absence:

```rust
struct BillingService<S, A> {
    store: S,
    audit: Option<A>,
}
```

The service can check whether auditing is available before using it.

However, do not make an essential dependency optional simply to avoid providing an implementation.

If every billing operation requires invoice storage, `store` should not be `Option<S>`.

An optional dependency should represent a real domain or configuration choice.

Another approach is to provide a harmless implementation:

```rust
struct NoopAudit;

impl NoopAudit {
    fn record(&self, _: &str) {}
}
```

A no-operation implementation can be useful when the absence of a feature should not require conditional logic throughout the application.

This is related to the Null Object pattern.

The choice depends on whether absence is meaningful and whether callers need to distinguish it.

## 5. Argument injection

Not every dependency needs to be stored inside a struct.

Sometimes a dependency is required only for one particular operation.

In that case, passing it as a function argument can be simpler.

For example:

```rust
trait Clock {
    fn millis(&self) -> u128;
}

fn session_expired<C: Clock>(
    last_activity: u128,
    timeout: u128,
    clock: &C,
) -> bool {
    clock.millis().saturating_sub(last_activity) > timeout
}
```

The function receives a clock whenever it needs to check expiration.

The clock is not stored in a long-lived service.

This is still dependency injection.

The distinction is about the lifetime and scope of the dependency:

- Constructor injection supplies a dependency when a component is created.
- Argument injection supplies a dependency when a particular operation is executed.

### When should you use each?

Use constructor injection when:

- a component requires the dependency throughout its lifetime;
- multiple methods need the same collaborator;
- the dependency is part of the component's stable configuration.

Use argument injection when:

- only one operation needs the dependency;
- different calls may require different collaborators;
- storing the dependency would create unnecessary state;
- the operation is naturally expressed as a function.

The important principle is to make dependencies explicit at the narrowest reasonable scope.

## 6. Dependency injection and ownership

Rust adds an important dimension to dependency injection: ownership.

When a component receives a dependency, we must decide whether it owns that dependency or merely borrows it.

This decision affects resource lifetimes, mutability, and the architecture of the component.

### Owning a dependency

The earlier example uses:

```rust
struct BillingService<S> {
    store: S,
}
```

The service owns `store`.

When the service is dropped, its owned store is dropped as well.

This is appropriate when the service is responsible for the lifecycle of its dependency.

For example, a service may own:

- a repository object;
- a configured HTTP client;
- a local cache;
- a connection-pool handle;
- an application-specific worker.

Ownership makes the resource relationship explicit.

### Borrowing a dependency

A service does not always need to own its dependencies.

Consider:

```rust
struct BillingService<'a, S> {
    store: &'a mut S,
}
```

The service borrows a mutable reference to the store.

It can use the store, but it does not own it.

The caller remains responsible for the store's lifetime.

This is useful when several operations need temporary access to an existing resource without transferring ownership.

For example:

```rust
fn process_billing<S: InvoiceStore>(
    store: &mut S,
    invoice_id: u64,
) -> Result<(), &'static str> {
    let mut billing = BillingService { store };

    billing.finalize(invoice_id)
}
```

Here, the billing service only exists for the duration of the operation.

The store remains owned by the caller.

### Shared dependencies

Sometimes multiple components need access to the same dependency.

Rust offers several ways to express this, depending on the requirements.

| Type | Purpose |
|---|---|
| `T` | Transfer ownership to a component |
| `&T` | Share temporary read-only access |
| `&mut T` | Give one component exclusive mutable access |
| `Rc<T>` | Share ownership in a single-threaded context |
| `Arc<T>` | Share ownership across threads |
| `Arc<Mutex<T>>` | Share ownership with synchronized mutable access |

These are not interchangeable convenience wrappers.

Each expresses a different ownership and synchronization model.

For example, a read-only configuration object may be shared through `Arc<T>`.

A mutable shared cache might need `Arc<Mutex<Cache>>`, or a more specialized synchronization primitive.

The important architectural question is not simply how to share a dependency.

It is whether shared ownership and shared mutation are actually necessary.

We will explore these choices in much greater depth in Part VI.

## 7. Generics: compile-time dependency injection

The billing example uses:

```rust
struct BillingService<S> {
    store: S,
}
```

This is generic dependency injection.

The type parameter `S` represents the concrete storage implementation.

The implementation requires:

```rust
impl<S: InvoiceStore> BillingService<S> {
    // ...
}
```

The compiler ensures that `S` implements `InvoiceStore`.

When we construct:

```rust
let billing = BillingService {
    store: MemoryStore::new(),
};
```

The compiler determines that the resulting type is:

```rust
BillingService<MemoryStore>
```

If we supplied a different implementation, the concrete service type would be different.

For example:

```rust
struct SqlStore;

impl InvoiceStore for SqlStore {
    fn save(&mut self, id: u64) -> Result<(), &'static str> {
        println!("saving invoice {id} to SQL storage");
        Ok(())
    }
}
```

We can construct:

```rust
let billing = BillingService {
    store: SqlStore,
};
```

Its type becomes:

```rust
BillingService<SqlStore>
```

The service's implementation remains unchanged.

### Static dispatch

Generic dependency injection normally uses static dispatch.

The compiler knows the concrete dependency type when compiling the component.

Conceptually:

```text
BillingService<MemoryStore>
          |
          v
MemoryStore::save()
```

And:

```text
BillingService<SqlStore>
          |
          v
SqlStore::save()
```

The compiler can generate specialized code for the concrete types.

This provides several advantages:

- no trait-object virtual dispatch;
- strong compile-time checking;
- opportunities for inlining and optimization;
- no runtime dependency registry;
- concrete types remain visible to the compiler.

However, generic composition has a cost.

Different concrete dependency types produce different service types. If many combinations exist, generic code can increase compilation work and binary size through monomorphization.

Monomorphization is the process by which the compiler generates concrete versions of generic code for the types used.

For many application components, this is a perfectly reasonable trade-off.

### When generics are appropriate

Generics are often the best starting point when:

- the dependency type is known during construction;
- the application uses a relatively small number of concrete implementations;
- static dispatch is desirable;
- runtime replacement is unnecessary;
- you want the compiler to enforce dependency compatibility.

Most small dependency graphs do not need trait objects or a dependency injection container.

## 8. Trait objects: runtime dependency injection

Sometimes the application must select an implementation at runtime.

For example, an application may load a notification provider based on configuration.

The selected provider might be:

- an email service;
- an SMS service;
- a local development notifier;
- a third-party notification plugin.

In such cases, the concrete type may not be known until runtime.

Trait objects provide one way to express this.

Consider:

```rust
trait NotificationSender {
    fn send(&self, address: &str) -> Result<(), &'static str>;
}
```

A service can store a trait object:

```rust
struct NotificationService {
    sender: Box<dyn NotificationSender>,
}

impl NotificationService {
    fn new(sender: Box<dyn NotificationSender>) -> Self {
        Self { sender }
    }

    fn notify(&self, address: &str) -> Result<(), &'static str> {
        self.sender.send(address)
    }
}
```

Now different concrete implementations can be supplied.

```rust
struct EmailSender;

impl NotificationSender for EmailSender {
    fn send(&self, address: &str) -> Result<(), &'static str> {
        println!("sending email to {address}");
        Ok(())
    }
}
```

```rust
struct SmsSender;

impl NotificationSender for SmsSender {
    fn send(&self, address: &str) -> Result<(), &'static str> {
        println!("sending SMS to {address}");
        Ok(())
    }
}
```

The application chooses the implementation:

```rust
let sender: Box<dyn NotificationSender> = Box::new(EmailSender);

let notifications = NotificationService::new(sender);
```

The service only knows about the trait object.

The concrete implementation is selected outside the service.

### Dynamic dispatch

Unlike generic dependency injection, trait objects use dynamic dispatch.

The concrete type is erased behind a trait object. A method call is dispatched through the trait object's virtual method table, commonly called a vtable.

Conceptually:

```text
NotificationService
        |
        v
dyn NotificationSender
        |
        v
      VTable
        |
        v
Concrete send() implementation
```

This allows different implementations to be selected at runtime.

The trade-offs include:

- an indirect method call;
- typically some form of indirection and storage;
- loss of direct access to the concrete type;
- trait-object compatibility requirements.

The flexibility can be valuable at plugin boundaries, runtime-selected integrations, and application extension points.

### Trait-object compatibility

Not every trait can be used as `dyn Trait`.

A trait must satisfy Rust's dyn-compatibility requirements.

For example, methods that require the implementing type's concrete `Self` in certain positions, or generic methods, can prevent a trait from being used as a trait object.

The exact rules matter when designing plugin interfaces.

For now, the practical lesson is to design a focused interface whose methods can be called through the trait object.

## 9. Closures as injected dependencies

A dependency does not always need to be represented by a trait.

Sometimes the required behavior is a single operation.

In that case, a closure can be an excellent dependency.

Consider a notification service:

```rust
struct NotificationService<F> {
    sender: F,
}

impl<F> NotificationService<F>
where
    F: Fn(&str) -> Result<(), &'static str>,
{
    fn new(sender: F) -> Self {
        Self { sender }
    }

    fn notify(&self, address: &str) -> Result<(), &'static str> {
        (self.sender)(address)
    }
}
```

Now inject a closure:

```rust
let notifications = NotificationService::new(
    |address| {
        println!("sending notification to {address}");
        Ok(())
    },
);
```

The service depends on behavior rather than a concrete notification implementation.

This can be useful for:

- callbacks;
- logging;
- retry policies;
- small external operations;
- test hooks;
- time providers;
- simple notification actions.

### Injecting a clock

For example, a function might need to obtain the current time.

Instead of directly reading the system clock, it can receive a clock operation:

```rust
fn create_timestamp<C>(clock: C) -> u128
where
    C: Fn() -> u128,
{
    clock()
}
```

Production code can provide the real clock operation.

A test can provide a deterministic value:

```rust
let timestamp = create_timestamp(|| 1_700_000_000);
```

The result no longer depends on the actual time at which the test runs.

This makes the operation deterministic.

### Choosing between closures and traits

Use a closure when:

- the dependency exposes one small operation;
- the behavior is naturally expressed as a callback;
- there is no meaningful need for a named abstraction;
- captured state is useful.

Use a trait when:

- several related operations belong together;
- the dependency represents a meaningful concept;
- multiple implementations need a shared contract;
- the interface deserves a name.

A closure can be injected just as effectively as a trait implementation.

Do not create a trait for every callback.

## 10. Compile-time composition versus runtime composition

We have now seen three common approaches:

1. Generics.
2. Trait objects.
3. Closures.

They all support dependency injection, but their composition models differ.

| Concern | Generics | Trait objects | Closures |
|---|---|---|---|
| Dispatch | Static | Dynamic | Usually static when generic |
| Concrete type | Known at compile time | Hidden behind trait object | Known to compiler when generic |
| Runtime selection | Not inherently | Yes | Possible through an enum or trait object |
| Interface | Trait bounds | Trait object | Callable type |
| Best fit | Stable component graphs | Plugins and runtime-selected implementations | Small injected operations |
| Main trade-off | Monomorphization and type complexity | Indirection and dynamic dispatch | Can become unclear with many callbacks |

### A practical rule

Start with generics.

Move to trait objects when the application genuinely needs runtime selection or an open-ended implementation boundary.

Use closures when the dependency is a small operation rather than a larger conceptual interface.

This avoids adding runtime complexity where compile-time composition is sufficient.

## 11. Dependency Injection versus Service Locator

Dependency Injection is often confused with another design technique called Service Locator.

They both provide access to dependencies, but they do so differently.

### Dependency Injection

A component receives its dependencies explicitly.

```rust
struct BillingService<S> {
    store: S,
}
```

The dependency is visible in the component's construction and type.

### Service Locator

A component obtains dependencies from a central registry when it needs them.

Conceptually:

```rust
struct BillingService;

impl BillingService {
    fn finalize(&self, invoice_id: u64) {
        let store = SERVICE_REGISTRY.get_store();

        store.save(invoice_id);
    }
}
```

The service does not declare its storage dependency in its constructor.

It discovers the dependency internally.

### Why Service Locator can be problematic

The main issue is hidden coupling.

A method might appear to require no dependencies, but internally it could depend on:

- a database;
- a network client;
- a clock;
- a logger;
- a configuration registry.

The caller cannot easily see these requirements.

This can make testing and reasoning about the component more difficult.

It also creates a global dependency on the registry itself.

### A comparison

| Concern | Dependency Injection | Service Locator |
|---|---|---|
| Dependency acquisition | Supplied from outside | Retrieved internally |
| Visibility | Explicit | Often hidden |
| Construction | Caller assembles dependencies | Registry provides them |
| Testing | Replace dependency during construction | Replace registry entries or global state |
| Coupling | Component depends on its required interface | Component depends on the locator and its registry |

A service locator can be appropriate in specific systems, but it should not be the default approach for ordinary application components.

Explicit dependencies are generally easier to understand.

## 12. The composition root

If individual services should not construct their own infrastructure, where should infrastructure be constructed?

The answer is the **composition root**.

The composition root is the part of the application responsible for creating concrete implementations and assembling them into a dependency graph.

For a small Rust application, this is often `main.rs`.

For a larger application, it may be a dedicated bootstrap or application initialization module.

Consider the following architecture:

```text
                Composition Root
                     |
          +----------+----------+
          |          |          |
          v          v          v
       Database    Clock     Notifier
          |          |          |
          +----------+----------+
                     |
                     v
                Application
                     |
          +----------+----------+
          |                     |
          v                     v
    BillingService       NotificationService
```

The root knows about concrete implementations.

The services know about the abstractions they require.

This gives the application a clear construction boundary.

### A small composition root

We can make the billing example more explicit.

```rust
struct Application<S> {
    billing: BillingService<S>,
}

impl<S: InvoiceStore> Application<S> {
    fn new(store: S) -> Self {
        Self {
            billing: BillingService { store },
        }
    }
}
```

The executable creates the application:

```rust
fn main() {
    let store = MemoryStore::new();

    let app = Application::new(store);

    let mut billing = app.billing;

    billing.finalize(42).unwrap();
}
```

This example is deliberately small. A real application might construct multiple repositories, services, network clients, and configuration objects.

The important point is that the concrete construction decisions are centralized.

### Why a composition root matters

Without a clear composition root, construction logic tends to spread throughout the application.

A service creates a repository. The repository creates a database connection. Another service creates a notification client.

Eventually, it becomes difficult to understand the full dependency graph.

A composition root makes that graph visible.

It also provides one location for environment-specific choices:

```text
Production:
    PostgreSQLStore
    SystemClock
    EmailSender

Testing:
    MemoryStore
    FixedClock
    FakeSender

Development:
    SQLiteStore
    SystemClock
    ConsoleSender
```

The business services do not need separate implementations for each environment.

The composition root supplies the appropriate collaborators.

## 13. Dependency direction and architecture

Dependency injection is closely related to the Dependency Inversion Principle.

The Dependency Inversion Principle says that high-level policy should not depend directly on low-level implementation details. Both should depend on suitable abstractions.

Consider the billing example again.

The high-level policy is invoice finalization.

The low-level detail is invoice persistence.

A desirable dependency structure is:

```text
High-level policy
       |
       v
  Abstraction
       ^
       |
Low-level implementation
```

The service depends on `InvoiceStore`.

The concrete store implements `InvoiceStore`.

The service does not need to import or construct a particular database client.

### Important distinction: injection alone is not enough

Suppose we write:

```rust
struct BillingService {
    database: DatabaseClient,
}
```

and pass the database client through a constructor.

This is technically dependency injection because the service receives its dependency externally.

However, the service is still coupled to the concrete database type.

Dependency injection and dependency inversion are related, but they are not identical.

- Dependency injection concerns how dependencies are supplied.
- Dependency inversion concerns the direction of dependencies between high-level policy and lower-level implementation.

A component can use dependency injection without achieving meaningful dependency inversion.

The abstraction must represent a useful boundary, not merely wrap a concrete implementation in another type.

### Avoid abstractions without a reason

It is also possible to overuse traits.

For example, if a tiny program has one in-memory implementation and no realistic possibility of substitution, introducing several layers of traits may make it harder to understand.

An abstraction is valuable when it protects a meaningful boundary or supports a genuine variation.

The goal is not to turn every struct into a trait.

The goal is to prevent important business policy from becoming inseparable from infrastructure details.

## 14. Testing with injected dependencies

One of the most practical benefits of dependency injection is testability.

Consider the billing service:

```rust
struct BillingService<S> {
    store: S,
}
```

It requires an implementation of `InvoiceStore`.

That means tests can supply a fake implementation.

For example:

```rust
use std::collections::HashSet;

struct FakeStore {
    saved: HashSet<u64>,
}

impl FakeStore {
    fn new() -> Self {
        Self {
            saved: HashSet::new(),
        }
    }
}

impl InvoiceStore for FakeStore {
    fn save(&mut self, id: u64) -> Result<(), &'static str> {
        self.saved.insert(id);
        Ok(())
    }
}
```

A test can now verify the billing behavior:

```rust
#[test]
fn finalizing_invoice_saves_it() {
    let store = FakeStore::new();

    let mut billing = BillingService { store };

    billing.finalize(42).unwrap();

    assert!(billing.store.saved.contains(&42));
}
```

The test does not need a real database.

It does not need network access.

It does not need database credentials or external services.

It verifies the service's behavior using a controlled dependency.

### Testing failures

A fake can also simulate failures.

```rust
struct FailingStore;

impl InvoiceStore for FailingStore {
    fn save(&mut self, _: u64) -> Result<(), &'static str> {
        Err("storage unavailable")
    }
}
```

Now the service's error handling can be tested:

```rust
#[test]
fn storage_failure_is_propagated() {
    let mut billing = BillingService {
        store: FailingStore,
    };

    let result = billing.finalize(42);

    assert_eq!(result, Err("storage unavailable"));
}
```

This test verifies that the billing service does not silently treat a failed storage operation as successful.

### Fake, mock, and stub

These terms are often used interchangeably, but they describe slightly different testing approaches.

- **Fake:** A lightweight working implementation used instead of the real dependency. An in-memory repository is a common example.
- **Stub:** An implementation that returns predefined values.
- **Mock:** An implementation used to verify expected interactions, such as whether a particular method was called.

Rust does not require a mocking framework to implement these techniques.

Traits and ordinary structs are enough for many tests.

Use a fake when the behavior itself matters. Use a stub when controlled return values are sufficient. Use interaction-focused mocks when verifying calls is genuinely important.

### Avoid testing only through mocks

A test that verifies every method call can become tightly coupled to the implementation's internal sequence.

If the implementation changes while the externally observable behavior remains correct, such tests may fail unnecessarily.

Prefer tests that verify meaningful outcomes and contracts.

For example, checking that an invoice was saved is often more valuable than checking that a particular private helper method was invoked.

## 15. Dependency graphs and circular dependencies

As applications grow, dependencies form a graph.

Consider:

```text
OrderService
    |
    v
InventoryService
    |
    v
NotificationService
```

This is a straightforward dependency chain.

But imagine:

```text
OrderService
    |
    v
InventoryService
    |
    v
OrderService
```

Now the services depend on each other.

This creates a circular dependency.

Circular dependencies can make construction difficult and indicate that responsibilities are not clearly separated.

Possible solutions include:

- extracting shared behavior into another component;
- introducing an event or message boundary;
- changing which component owns the workflow;
- passing a narrower capability instead of an entire service;
- reorganizing the dependency direction.

For example, if inventory needs to notify the order system about stock changes, it may not need a direct reference to the entire `OrderService`.

It might publish a `StockChanged` event or invoke a narrow interface.

This is where dependency injection connects with other architectural concepts.

A dependency graph should ideally have a clear direction, with high-level coordination occurring at an appropriate boundary.

### Dependency graphs and construction order

A component generally needs its dependencies to exist before it can be constructed.

For example:

```text
Database
    |
    v
InvoiceRepository
    |
    v
BillingService
    |
    v
Application
```

This means construction naturally follows the dependency direction:

1. Create the database.
2. Create the repository using the database.
3. Create the billing service using the repository.
4. Create the application using the service.

This is one reason the composition root is valuable: it can make construction order explicit.

In more complicated systems, cyclic initialization requirements should be treated as an architectural warning rather than immediately solved with global mutable state.

## 16. Runtime configuration and dependency selection

Dependency injection is particularly useful when applications need different implementations in different environments.

Suppose a notification system supports multiple providers.

The configuration might contain:

```text
NOTIFICATION_PROVIDER=email
```

The composition root reads the configuration and selects the implementation.

Conceptually:

```rust
enum NotificationMode {
    Email,
    Console,
}
```

The application can select a concrete implementation:

```rust
let sender: Box<dyn NotificationSender> = match mode {
    NotificationMode::Email => Box::new(EmailSender),
    NotificationMode::Console => Box::new(ConsoleSender),
};
```

The notification service receives the selected sender.

The service itself does not need to read environment variables or interpret configuration.

This separation is important:

- Configuration determines which implementation should be selected.
- The composition root constructs that implementation.
- The service receives the resulting dependency.
- The service focuses on its own behavior.

Do not make every service read environment variables independently.

That spreads configuration concerns throughout the application and makes testing more difficult.

## 17. Dependency injection in larger Rust applications

In a small program, `main.rs` may be enough to serve as the composition root.

As an application grows, construction logic can become substantial.

For example:

```text
src/
├── main.rs
├── bootstrap.rs
├── config.rs
├── domain/
│   ├── invoice.rs
│   └── billing.rs
├── application/
│   └── billing_service.rs
└── infrastructure/
    ├── database.rs
    └── notification.rs
```

The exact directory structure is not mandatory.

The architectural distinction matters more:

- Domain code should not construct database clients.
- Application services should receive the collaborators they need.
- Infrastructure modules should implement the required interfaces.
- Bootstrap code should assemble the concrete graph.

A larger application might have a function such as:

```rust
fn build_application(config: Config) -> Result<Application, BuildError> {
    // Construct infrastructure.
    // Construct repositories.
    // Construct application services.
    // Return the assembled application.
}
```

The function can return an error if required infrastructure cannot be initialized.

This is often preferable to allowing individual services to discover missing dependencies at arbitrary points during execution.

### Should you use a dependency injection container?

Some languages and frameworks use containers that automatically discover, construct, and inject dependencies.

Rust applications do not generally need such a container.

Rust's type system and explicit construction style make manual composition relatively natural.

A container may still be useful in a system with a very large, highly dynamic dependency graph, but it introduces additional complexity.

Before introducing one, ask:

- Is manual construction actually difficult?
- Are dependencies selected dynamically?
- Does the container solve a concrete lifecycle or registration problem?
- Does it make the dependency graph more understandable or less visible?
- Are type safety and ownership still clear?

For many Rust applications, explicit constructors and a composition root are enough.

## 18. Common mistakes

### 1. Constructing infrastructure inside business services

A service that creates its own database client is coupled to that implementation.

Move infrastructure construction to the composition root and inject the required dependency.

### 2. Using global mutable state as a dependency registry

Global registries hide dependencies and can complicate testing, synchronization, and initialization.

Prefer explicit constructor or argument injection unless global access is genuinely part of the system's design.

### 3. Introducing traits for every dependency

Not every dependency needs a trait.

A concrete type may be sufficient when no meaningful variation or boundary exists.

Use abstractions when they improve the design.

### 4. Confusing dependency injection with dependency inversion

Passing a concrete database client through a constructor is injection, but the service still depends on a concrete type.

Use an appropriate abstraction when the high-level policy should remain independent of infrastructure.

### 5. Using trait objects everywhere

Trait objects are useful for runtime composition, but they are not automatically superior to generics.

Prefer generics when the concrete type is known during construction and static dispatch is sufficient.

### 6. Making required dependencies optional

If a component cannot function without a dependency, represent it as required.

Do not use `Option` merely to make construction easier.

### 7. Creating one enormous composition root

A composition root should assemble the application, not contain all application behavior.

Keep construction and business logic separate.

### 8. Sharing mutable dependencies unnecessarily

Wrapping every dependency in `Arc<Mutex<T>>` can introduce synchronization complexity and obscure ownership.

First decide whether shared ownership or mutation is actually needed.

### 9. Hiding dependencies in closures or callbacks

Closures are useful injection points, but a large collection of unnamed callbacks can become difficult to understand.

If the callbacks form a meaningful interface, consider defining a trait or dedicated component.

## 19. When to use Dependency Injection

Dependency injection is useful when:

- a component depends on infrastructure that should be replaceable;
- tests need controlled implementations;
- multiple environments require different collaborators;
- the application has clear component boundaries;
- construction should be separated from business behavior;
- runtime-selected implementations are required;
- resource ownership should be explicit.

It is particularly valuable in:

- database-backed applications;
- network services;
- payment and billing systems;
- notification systems;
- job schedulers;
- applications with plugin boundaries;
- systems that require extensive automated testing.

However, do not inject every value.

A simple integer calculation does not need an elaborate dependency interface.

A pure function that receives all its input as ordinary arguments is already easy to test.

Dependency injection is most useful for collaborators whose implementations, lifecycles, or external effects matter.

## 20. Exercises

### Exercise 1: Inject a clock and test expired sessions

Create a session service that determines whether a session has expired.

Requirements:

- define a clock abstraction;
- inject the clock into the service;
- implement a production clock;
- implement a deterministic fake clock;
- test both valid and expired sessions without depending on real time.

Explain why directly reading the system clock inside the service makes tests less predictable.

### Exercise 2: Compare a generic service and `dyn InvoiceStore`

Implement the billing service twice:

1. Using a generic type parameter constrained by `InvoiceStore`.
2. Using `Box<dyn InvoiceStore>`.

Compare:

- dispatch;
- ownership;
- flexibility;
- compile-time guarantees;
- runtime behavior;
- suitability for plugins.

Explain which approach you would choose for a small application with one storage implementation.

### Exercise 3: Replace a global repository with constructor injection

Imagine an application that uses a global repository registry.

Refactor it so that the repository is supplied when the service is constructed.

Explain:

- which dependencies become visible;
- how testing improves;
- whether the service becomes easier to understand;
- whether the registry is still necessary.

### Exercise 4: Build a small composition root

Create an application containing:

- a billing service;
- an invoice repository;
- a notification service;
- a clock.

Construct all concrete implementations in one application initialization function.

Pass the dependencies into their respective services.

Draw the dependency graph and explain the construction order.

### Exercise 5: Explain when an injected closure is preferable

Create a service that needs to perform one small external operation.

Implement it once using a trait and once using an injected closure.

Compare the interfaces and explain when a closure is sufficiently expressive.

### Exercise 6: Identify a circular dependency

Design two services that depend on each other.

Explain why their construction becomes difficult.

Refactor the design by introducing a narrower interface, a separate coordinator, or an event boundary.

### Exercise 7: Separate production and testing configurations

Create two dependency graphs:

**Production**
- persistent storage;
- real clock;
- external notification sender.

**Testing**
- in-memory storage;
- fixed clock;
- fake notification sender.

Use the same application service implementation in both cases.

Explain why the application service should not need to know which environment is active.

### Exercise 8: Ownership of injected dependencies

Implement a service that owns its repository.

Then implement an alternative that borrows a repository.

Explain:

- who is responsible for destroying the repository;
- how long each service can live;
- when mutable borrowing is preferable;
- when shared ownership might be justified.

## Chapter summary

Dependency Injection separates component construction from component behavior.

Instead of constructing or locating dependencies internally, a component receives the collaborators it requires.

In Rust, dependency injection is naturally expressed through constructors, function arguments, generics, traits, closures, and ownership.

The major approaches are:

- **Generics:** compile-time composition with static dispatch.
- **Trait objects:** runtime composition with dynamic dispatch.
- **Closures:** lightweight injection of individual operations.
- **Constructor injection:** supplying dependencies when a component is created.
- **Argument injection:** supplying dependencies for a particular operation.

The composition root constructs concrete implementations and assembles the dependency graph.

This keeps infrastructure decisions outside business services and makes it easier to replace dependencies during testing or configuration.

The most important distinction is that dependency injection is about how dependencies are supplied, while dependency inversion is about the direction of architectural dependencies.

**The key principle: a component should receive the capabilities it needs without taking responsibility for locating or constructing the infrastructure that provides them.**
