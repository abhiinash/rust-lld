# Chapter 6

# Interfaces, Dependency Inversion, and Dependency Injection

## Learning objectives

By the end of this chapter, you should be able to:

- distinguish an interface from an implementation, a data format, and a concrete type;
- understand why interfaces exist and what makes a useful interface;
- design Rust traits around capabilities and behavioural contracts;
- apply dependency inversion to separate high-level policy from infrastructure;
- understand dependency injection and constructor-based composition;
- choose between generics, trait objects, and closures;
- understand the role of a composition root in an application;
- recognize when an interface or injection mechanism adds unnecessary complexity.

## 1. Why do interfaces exist?

Imagine an application that registers users and sends them a welcome notification.

The registration workflow might initially look like this:

```rust
fn register_user(email: &str) {
    println!("created {email}");
    println!("POST /welcome {email}");
}
```

This is enough to demonstrate the idea, but the function mixes two different concerns:

1. The application decides that a user should be registered.
2. The application communicates with an external notification system.

The registration operation does not inherently require HTTP. It requires the ability to send a welcome notification.

That distinction is important.

An HTTP request is one possible implementation of the notification capability. It is not the capability itself.

Imagine that the application later changes its notification mechanism:

- from HTTP to SMTP;
- from SMTP to a message queue;
- from a message queue to an internal notification service;
- from a real notification service to a fake implementation during testing.

If registration logic is directly tied to one of these mechanisms, changing the infrastructure can force changes to the business logic.

An interface gives us a way to describe what the application needs without describing how that requirement is fulfilled.

### 1.1 Interface versus implementation

An interface describes an expected set of operations and their meaning.

An implementation provides the actual behaviour behind those operations.

For example:

```rust
trait WelcomeNotifier {
    fn welcome(&self, email: &str) -> Result<(), &'static str>;
}
```

This trait describes a capability: sending a welcome notification.

It does not specify whether the notification is sent through HTTP, email, a message queue, or some other mechanism.

A concrete implementation can provide that behaviour:

```rust
struct RecordingNotifier;

impl WelcomeNotifier for RecordingNotifier {
    fn welcome(&self, email: &str) -> Result<(), &'static str> {
        println!("welcome queued for {email}");

        Ok(())
    }
}
```

Another implementation could communicate with an external service.

Both implementations satisfy the same interface.

The important point is that the consumer does not need to understand their internal details.

| Concept | Meaning |
|---|---|
| Interface | Describes the operations and behavioural expectations available to a consumer |
| Implementation | Provides the actual behaviour |
| Consumer | Uses the capability described by the interface |
| Concrete type | A particular type that provides the implementation |

### 1.2 An interface is not a data format

The word *interface* is used in several areas of computing.

A graphical user interface describes how a human interacts with a program.

An API describes how software components communicate.

A data format describes how information is represented and exchanged.

A Rust trait describes a set of operations that a type can implement.

These ideas are related by the general concept of a boundary, but they are not interchangeable.

In this chapter, an interface primarily means a programming abstraction through which one component communicates with another.

Rust traits are one of the main mechanisms for expressing such interfaces.

---

## 2. Designing interfaces around capabilities

A common mistake is to design interfaces around implementation categories instead of actual requirements.

For example, a programmer might create a trait called `Database` because a component needs to retrieve a user.

But does the component really need a database?

Perhaps it only needs to answer one question:

- Does a user with this email address already exist?

The application requirement is much smaller than the technology being used to satisfy it.

A better interface expresses that requirement:

```rust
trait UserRepository {
    fn contains_email(&self, email: &str) -> bool;
}
```

This trait does not expose SQL queries, connection pools, database transactions, or a particular database engine.

It describes a capability that the application requires.

A database-backed implementation can provide it. An in-memory implementation can provide it. A remote service can provide it.

### 2.1 Interfaces should belong to the consumer's needs

Consider a registration policy:

```rust
trait UserRepository {
    fn contains_email(&self, email: &str) -> bool;
}

struct RegistrationPolicy<R> {
    users: R,
}

impl<R: UserRepository> RegistrationPolicy<R> {
    fn can_register(&self, email: &str) -> bool {
        !email.is_empty() && !self.users.contains_email(email)
    }
}
```

The policy needs to know whether an email address is already registered.

It does not need to know how that information is stored.

The repository interface expresses the requirement from the perspective of the policy.

This is a useful way to approach interface design:

1. Identify the component that needs a capability.
2. Describe the smallest meaningful operation that satisfies that need.
3. Keep implementation-specific details outside the consumer.
4. Define the behavioural contract clearly.

This approach is closely related to the Interface Segregation Principle from Chapter 5.

### 2.2 Traits are not labels

A trait should represent meaningful behaviour.

Consider:

```rust
trait Database {
    fn connect(&self);
}
```

The trait might technically work, but it does not communicate much about what a consumer can actually do.

Does it support reading? Writing? Transactions? Queries? Migrations?

A trait called `UserRepository` with operations related to user retrieval and persistence may communicate a much clearer capability.

Good names describe what the consumer can rely on, not necessarily the technology used underneath.

### 2.3 Interfaces are contracts

A trait is more than a collection of method signatures.

It establishes a contract between the consumer and the implementation.

Consider a clock abstraction:

```rust
trait Clock {
    fn now_millis(&self) -> u128;
}
```

A system clock can implement it:

```rust
struct SystemClock;

impl Clock for SystemClock {
    fn now_millis(&self) -> u128 {
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_millis()
    }
}
```

A fixed clock can provide a deterministic value:

```rust
struct FixedClock(u128);

impl Clock for FixedClock {
    fn now_millis(&self) -> u128 {
        self.0
    }
}
```

Both implementations satisfy the method signature.

However, the trait's contract still needs clarification.

For example:

- Does the clock represent wall-clock time?
- Is its value guaranteed to increase?
- Can its value move backwards?
- Is the clock safe to share between threads?
- Does it represent milliseconds since the Unix epoch?

A system clock is not necessarily monotonic. If an application needs elapsed-time measurement, a monotonic clock is generally more appropriate than wall-clock time.

The trait's name and documentation should communicate the guarantee that consumers can rely on.

This connects to Chapter 5's Liskov Substitution Principle: implementations must preserve the behavioural expectations of their consumers.

---

## 3. Dependency inversion

Dependency inversion is concerned with the direction of dependencies between components.

Imagine a registration policy that directly depends on a concrete database implementation:

```rust
struct PostgresUserRepository;

impl PostgresUserRepository {
    fn contains_email(&self, email: &str) -> bool {
        // Execute a PostgreSQL query.
        false
    }
}

struct RegistrationPolicy {
    users: PostgresUserRepository,
}
```

The registration policy contains application rules, but it also knows which database implementation is being used.

This creates an architectural dependency from high-level policy toward a low-level technical detail.

If the application changes its database, the registration policy may need to change as well.

The problem is not that PostgreSQL is a bad choice. The problem is that the registration policy does not need to know about PostgreSQL at all.

### 3.1 High-level policy and low-level detail

A useful way to understand dependency inversion is to distinguish two kinds of components.

**High-level policy**

Contains the decisions and rules that give the application its purpose.

Examples:

- deciding whether a user can register;
- calculating an invoice total;
- applying a discount;
- determining whether a payment should be accepted.

**Low-level implementation**

Provides technical mechanisms that allow the application to perform those operations.

Examples:

- database access;
- HTTP communication;
- file storage;
- message queues;
- external APIs.

High-level policy should not become tightly coupled to the details of these mechanisms.

Instead, both sides should depend on an appropriate abstraction.

### 3.2 Invert the dependency using a trait

We can define the required capability:

```rust
trait UserRepository {
    fn contains_email(&self, email: &str) -> bool;
}
```

Then make the registration policy depend on that capability:

```rust
struct RegistrationPolicy<R> {
    users: R,
}

impl<R: UserRepository> RegistrationPolicy<R> {
    fn can_register(&self, email: &str) -> bool {
        !email.is_empty() && !self.users.contains_email(email)
    }
}
```

Now the registration policy does not depend on a particular database.

It depends on the `UserRepository` abstraction.

A concrete implementation can provide the capability:

```rust
use std::collections::HashSet;

struct MemoryUserRepository {
    emails: HashSet<String>,
}

impl UserRepository for MemoryUserRepository {
    fn contains_email(&self, email: &str) -> bool {
        self.emails.contains(email)
    }
}
```

The policy can use this implementation without knowing how it stores the information.

A PostgreSQL-backed implementation could provide the same behaviour using SQL.

The dependency direction has changed:

- the policy defines what it needs;
- implementations satisfy that requirement;
- the policy does not import or depend on a specific storage technology.

### 3.3 Why is this called inversion?

In a conventional design, a high-level component may directly depend on a low-level implementation.

The low-level component provides the functionality, and the high-level component calls it.

With dependency inversion, the high-level requirement is expressed through an abstraction. The low-level implementation conforms to that abstraction.

The concrete implementation still performs the work, but the high-level component no longer depends on its concrete type.

This is the inversion: the dependency relationship is organized around the abstraction rather than the implementation detail.

### 3.4 Dependency inversion and information hiding

Chapter 3 introduced information hiding: a component should hide internal decisions that other components do not need to know.

Dependency inversion applies that idea to architectural relationships.

A registration policy does not need to know:

- which database is used;
- how connections are managed;
- how queries are written;
- how records are serialized;
- how the repository stores its data.

It needs a reliable answer to a specific question.

The abstraction hides the implementation decisions behind that capability.

This also connects to Chapter 2's discussion of dependency direction and Chapter 5's Dependency Inversion Principle.

---

## 4. Dependency inversion versus dependency injection

These two terms are frequently used together, but they describe different ideas.

**Dependency inversion is a design principle.**

It determines how components should depend on one another.

**Dependency injection is a technique.**

It supplies a component with the dependencies it needs instead of making that component construct them internally.

Consider:

```rust
struct RegistrationPolicy<R> {
    users: R,
}
```

The policy receives its repository as a field.

A caller can construct the dependency and provide it:

```rust
let repository = MemoryUserRepository {
    emails: HashSet::new(),
};

let policy = RegistrationPolicy {
    users: repository,
};
```

The repository was injected into the policy.

The policy does not create its own database or storage implementation.

This makes the dependency explicit.

### 4.1 Constructor injection

One common way to inject dependencies is through a constructor.

```rust
struct RegistrationService<N> {
    notifier: N,
}

impl<N: WelcomeNotifier> RegistrationService<N> {
    fn new(notifier: N) -> Self {
        Self { notifier }
    }
}
```

The caller supplies the notifier when creating the service:

```rust
let notifier = RecordingNotifier;

let service = RegistrationService::new(notifier);
```

This is constructor injection.

The component receives everything it needs at construction time.

The advantages are straightforward:

- dependencies are visible;
- required dependencies cannot be silently omitted;
- the component does not need to construct infrastructure;
- tests can supply alternative implementations;
- the lifetime and ownership of dependencies are easier to reason about.

Rust's ownership system also makes it clear whether the component owns a dependency or merely borrows it.

### 4.2 Field injection and hidden dependencies

Consider a different approach:

```rust
static GLOBAL_NOTIFIER: RecordingNotifier = RecordingNotifier;

fn register_user(email: &str) {
    let _ = GLOBAL_NOTIFIER.welcome(email);
}
```

This example uses a global dependency.

The registration function does not reveal that it requires a notifier. Its dependency is hidden outside its signature.

Hidden dependencies make code harder to understand and test.

They can also introduce problems involving shared mutable state, initialization, concurrency, and test isolation.

Explicit dependency injection makes these relationships visible.

### 4.3 Constructor injection is not always necessary

Not every function needs a long-lived dependency stored in a struct.

A function can receive a dependency directly as an argument:

```rust
fn register_user<N: WelcomeNotifier>(
    notifier: &N,
    email: &str,
) -> Result<(), &'static str> {
    if email.is_empty() {
        return Err("email is required");
    }

    notifier.welcome(email)
}
```

This is also dependency injection.

The dependency is supplied to the function rather than constructed inside it.

Use the simplest mechanism that expresses the relationship clearly.

---

## 5. Generics versus trait objects

Rust provides two major ways to write code that works with different trait implementations:

- generics with trait bounds;
- trait objects using `dyn Trait`.

Both allow a component to depend on behaviour rather than one concrete implementation.

However, they differ in how the implementation is selected and invoked.

### 5.1 Generics and static dispatch

Consider:

```rust
trait WelcomeNotifier {
    fn welcome(&self, email: &str) -> Result<(), &'static str>;
}

fn send_welcome<N: WelcomeNotifier>(
    notifier: &N,
    email: &str,
) -> Result<(), &'static str> {
    notifier.welcome(email)
}
```

The function accepts any type that implements `WelcomeNotifier`.

The compiler knows the concrete type when compiling each use of the generic function.

This allows static dispatch.

For example:

```rust
struct RecordingNotifier;

impl WelcomeNotifier for RecordingNotifier {
    fn welcome(&self, email: &str) -> Result<(), &'static str> {
        println!("recorded welcome for {email}");
        Ok(())
    }
}
```

When `send_welcome` is used with `RecordingNotifier`, the compiler generates code specialized for that concrete type through monomorphization.

This often allows inlining and other optimizations.

The trade-off is that different concrete types can result in separate generated versions of generic code, increasing code size in some situations.

### 5.2 Trait objects and dynamic dispatch

A trait object allows the concrete implementation to be selected at runtime.

```rust
fn send_from_box(
    notifier: &dyn WelcomeNotifier,
    email: &str,
) -> Result<(), &'static str> {
    notifier.welcome(email)
}
```

The caller can supply different implementations through a trait object.

For example:

```rust
struct ConsoleNotifier;

impl WelcomeNotifier for ConsoleNotifier {
    fn welcome(&self, email: &str) -> Result<(), &'static str> {
        println!("console notification for {email}");
        Ok(())
    }
}
```

A trait object can be stored behind a pointer:

```rust
let notifier: Box<dyn WelcomeNotifier> =
    Box::new(ConsoleNotifier);
```

The concrete implementation is not encoded directly in the surrounding variable's type.

Instead, method calls use dynamic dispatch through the trait object's vtable.

A trait object is useful when the program needs to hold or receive different concrete implementations through one common interface.

### 5.3 The practical differences

| Generics | Trait objects |
|---|---|
| Concrete type known at compile time | Concrete type can be selected at runtime |
| Static dispatch | Dynamic dispatch |
| Uses monomorphization | Uses a vtable for method dispatch |
| Often allows more optimization | Adds indirection and dynamic dispatch |
| Each concrete type may produce specialized code | Different implementations can share one trait-object type |
| Useful for compile-time composition | Useful for runtime-selected implementations |

Neither approach is universally better.

### 5.4 When should you use generics?

Generics are often the natural default in Rust when:

- the concrete implementation is known during compilation;
- a component is built around one implementation at a time;
- performance-sensitive code benefits from static dispatch;
- you want the compiler to specialize behaviour for a concrete type.

For example:

```rust
struct Checkout<C, R> {
    clock: C,
    receipts: R,
}
```

The checkout component can work with any suitable clock and receipt store without needing runtime polymorphism.

### 5.5 When should you use trait objects?

Trait objects are useful when:

- implementations are selected at runtime;
- a collection must store different concrete types behind one interface;
- a plugin system loads implementations dynamically;
- an application needs a runtime-configured implementation;
- the surrounding code should not be generic over the concrete type.

For example:

```rust
let notifiers: Vec<Box<dyn WelcomeNotifier>> = vec![
    Box::new(RecordingNotifier),
    Box::new(ConsoleNotifier),
];
```

The collection can contain different concrete types because each element is represented through the same trait-object type.

### 5.6 Object safety and dyn compatibility

Not every trait can be used as a trait object.

A trait must satisfy Rust's dyn-compatibility requirements.

For example, a trait with a method that returns `Self` generally cannot be used directly as a trait object:

```rust
trait Factory {
    fn create() -> Self;
}
```

The problem is that the concrete return type is not known through the trait object.

Methods with generic type parameters also impose restrictions.

When a trait is intended for `dyn Trait`, its design must respect these requirements.

For the full rules, consult the Rust Reference's section on trait objects and dyn compatibility:

https://doc.rust-lang.org/reference/items/traits.html#dyn-compatibility

---

## 6. Closures as lightweight dependencies

Sometimes a component needs only one injected operation.

Creating a trait for that single operation may be unnecessary.

Rust closures can serve as lightweight dependencies.

Consider email registration:

```rust
fn normalize_email(email: &str) -> String {
    email.trim().to_ascii_lowercase()
}

fn validate_and_register<F>(
    email: &str,
    register: F,
) -> Result<(), &'static str>
where
    F: FnOnce(&str) -> Result<(), &'static str>,
{
    let normalized = normalize_email(email);

    if normalized.is_empty() {
        return Err("email is required");
    }

    register(&normalized)
}
```

The function receives an operation that it can invoke.

The caller decides what that operation does:

```rust
validate_and_register(
    "ada@example.com",
    |email| {
        println!("registering {email}");
        Ok(())
    },
)?;
```

The closure might write to a database, call an API, or record an event in a test.

The function does not need to know.

### 6.1 Fn, FnMut, and FnOnce

Rust provides three main closure traits:

| Trait | Meaning |
|---|---|
| `Fn` | Can be called through a shared reference |
| `FnMut` | Can be called through a mutable reference |
| `FnOnce` | Can be called by consuming the closure |

The distinction concerns how the closure captures and uses its environment.

`Fn` is suitable when the operation does not need to mutate captured state or consume captured values.

`FnMut` allows mutation of captured state.

`FnOnce` allows the closure to consume captured values and is appropriate when the operation may only be called once.

For example, a registration callback that may be invoked once can use `FnOnce`.

A callback that must be called repeatedly may require `Fn` or `FnMut`, depending on its behaviour.

### 6.2 When should you choose a closure instead of a trait?

A closure is often suitable when:

- there is one operation to inject;
- the dependency is local to a function;
- the operation does not represent a broader capability;
- creating a named abstraction would add unnecessary structure.

A trait is often more suitable when:

- several related operations form one capability;
- the dependency is a long-lived component;
- multiple types need to implement a shared contract;
- the interface deserves a meaningful name and documentation;
- the abstraction is shared across several parts of the system.

A closure is not a replacement for every trait.

It is simply another tool for expressing a dependency.

---

## 7. Constructor injection and ownership

Rust's ownership model adds an important dimension to dependency injection.

When a component receives a dependency, we must decide whether it owns that dependency or borrows it.

### 7.1 Owning a dependency

Consider:

```rust
struct RegistrationService<N> {
    notifier: N,
}
```

The service owns its notifier.

When the service is dropped, the notifier field is dropped as part of it.

This is often the simplest design when the service has a clear ownership relationship with its dependencies.

### 7.2 Borrowing a dependency

Alternatively:

```rust
struct RegistrationService<'a, N> {
    notifier: &'a N,
}
```

Now the service borrows the notifier.

The notifier must outlive the service.

This can be useful when several components share access to one dependency and the ownership relationship belongs elsewhere.

However, borrowing introduces lifetime relationships that must be managed.

### 7.3 Shared ownership

Sometimes multiple components need to own a reference to the same dependency.

Rust provides several tools for this:

- `Rc<T>` for shared ownership in single-threaded programs;
- `Arc<T>` for shared ownership across threads;
- `Mutex<T>` and `RwLock<T>` for synchronized interior mutability when needed.

For example:

```rust
use std::sync::Arc;

struct SharedService<N> {
    notifier: Arc<N>,
}
```

This allows multiple owners to share the same notifier.

But shared ownership should be introduced because the ownership model requires it, not merely because it appears convenient.

The choice between owning, borrowing, and shared ownership is part of interface and dependency design.

---

## 8. The composition root

As an application grows, it may contain many dependencies.

A registration service might require:

- a user repository;
- a notification provider;
- a clock;
- a configuration object;
- a logger.

A checkout service might require:

- a payment processor;
- an inventory repository;
- a receipt store;
- a clock.

At some point, the application needs a place where these concrete implementations are created and connected.

This is called the **composition root**.

A composition root is the part of an application responsible for constructing the object graph: the components and dependencies that work together to form the running system.

### 8.1 Separate construction from policy

Consider:

```rust
struct RecordingRepository;

impl UserRepository for RecordingRepository {
    fn contains_email(&self, _email: &str) -> bool {
        false
    }
}
```

The registration policy does not construct this repository itself.

Instead, the application creates the concrete dependency and supplies it:

```rust
fn main() {
    let repository = RecordingRepository;

    let policy = RegistrationPolicy {
        users: repository,
    };

    println!(
        "can register: {}",
        policy.can_register("ada@example.com")
    );
}
```

The `main` function is acting as a small composition root.

It knows the concrete implementation and connects it to the policy.

The policy does not need to know that `RecordingRepository` exists.

### 8.2 A larger application structure

A project might organize its modules like this:

```text
src/
├── main.rs
├── application/
│   ├── registration.rs
│   └── checkout.rs
├── domain/
│   └── user.rs
├── ports/
│   ├── user_repository.rs
│   └── welcome_notifier.rs
└── infrastructure/
    ├── postgres_repository.rs
    └── http_notifier.rs
```

This is only one possible structure.

The important idea is that application policy and infrastructure implementation are separated, while the composition root connects them.

A small project does not need this exact directory layout. A large project may organize its boundaries differently.

The composition root is a responsibility, not a mandatory folder name.

### 8.3 Why is a composition root useful?

Without a clear construction boundary, concrete dependencies can spread throughout the application.

One module creates a database connection. Another creates an HTTP client. Another reads configuration directly. Another constructs a logger.

This makes it difficult to understand how the application is assembled.

A composition root provides one place to answer questions such as:

- Which database implementation is being used?
- Which notification provider is active?
- Which configuration is supplied?
- Which services share dependencies?
- How are test implementations substituted for production implementations?

It also provides a natural place to configure the application.

---

## 9. Testing through dependency boundaries

One of the most useful consequences of explicit dependencies is that components can be tested without requiring their real infrastructure.

Consider the welcome notifier:

```rust
trait WelcomeNotifier {
    fn welcome(&self, email: &str) -> Result<(), &'static str>;
}
```

A production implementation might communicate with an external notification service.

But a unit test does not need a real network connection.

It can use a fake implementation:

```rust
use std::cell::RefCell;

struct FakeNotifier {
    sent: RefCell<Vec<String>>,
}

impl WelcomeNotifier for FakeNotifier {
    fn welcome(&self, email: &str) -> Result<(), &'static str> {
        self.sent.borrow_mut().push(email.to_string());

        Ok(())
    }
}
```

Now a test can verify that registration sends the expected notification:

```rust
#[test]
fn registration_sends_welcome_notification() {
    let notifier = FakeNotifier {
        sent: RefCell::new(Vec::new()),
    };

    let service = RegistrationService::new(notifier);

    service.register("ada@example.com").unwrap();

    assert_eq!(
        service.notifier.sent.borrow().as_slice(),
        ["ada@example.com"]
    );
}
```

This example uses `RefCell` because the trait method takes `&self` while the fake needs to record calls.

In a larger design, the choice between `&self` and `&mut self` should reflect the intended behaviour and concurrency requirements.

### 9.1 Test behaviour, not implementation details

A useful test verifies what the consumer promises to do.

For registration, that might include:

- rejecting an empty email address;
- sending a notification after successful registration;
- propagating a notification failure;
- not sending a notification when validation fails.

It should not need to verify the internal HTTP request format if the test is focused on registration policy.

That belongs in tests for the HTTP notifier implementation.

### 9.2 Fakes, stubs, and mocks

These terms describe different testing techniques.

- A **stub** supplies predefined responses.
- A **fake** provides a simplified working implementation.
- A **mock** records or verifies expected interactions.

The terminology is not always used consistently, but the underlying distinction is useful.

A fake repository might store users in a `HashSet`.

A stub clock might always return a fixed timestamp.

A mock notifier might record whether a notification was sent.

The important point is that test doubles should preserve the behavioural contract expected by the component being tested.

A test double that behaves differently from production in a relevant way can produce misleading test results.

---

## 10. Avoiding artificial interfaces

Interfaces and dependency injection are useful, but they are not free.

Every abstraction introduces another concept that developers must understand.

A trait may create additional files, types, implementations, generic parameters, and indirection.

That complexity is worthwhile when it protects a meaningful boundary. It is unnecessary when the abstraction does not solve a real problem.

### 10.1 A trait with one implementation

Suppose an application has one small function:

```rust
fn normalize_email(email: &str) -> String {
    email.trim().to_ascii_lowercase()
}
```

Creating a trait for this operation may not improve anything.

The function is pure, simple, and has no external dependency.

A trait would add structure without isolating a meaningful implementation detail.

### 10.2 Testing is not the only reason to create an interface

A common justification for introducing a trait is that it makes unit testing easier.

Testing is valuable, but it should not be the only consideration.

An abstraction may also be useful because:

- several implementations are genuinely expected;
- the dependency crosses an architectural boundary;
- the consumer should not know the implementation technology;
- the capability is shared across multiple components;
- the contract is meaningful independently of its implementation.

Conversely, a component should not be forced through multiple layers of traits just to make every function replaceable in a test.

A design with too many abstractions can be harder to understand than a design with a few direct dependencies.

### 10.3 A practical decision guide

| Situation | A reasonable choice |
|---|---|
| One pure operation | A normal function |
| One injected callback | A closure |
| Several related operations form a capability | A trait |
| Concrete implementation is known at compile time | Generics |
| Different implementations are selected at runtime | A trait object |
| One component owns its dependency | A concrete field or generic field |
| Several components share ownership | `Rc<T>` or `Arc<T>` when appropriate |
| Application infrastructure must be assembled | A composition root |

These are guidelines, not strict rules.

The right choice depends on the requirements and the ownership structure of the application.

---

## 11. Common mistakes

### 11.1 Confusing dependency inversion with dependency injection

Dependency inversion describes the direction of dependencies.

Dependency injection describes how dependencies are supplied.

A component can receive a concrete dependency through a constructor without applying dependency inversion.

### 11.2 Creating traits that mirror implementation libraries

An application interface should describe the capability its consumer needs.

It should not automatically reproduce the entire API of a database driver or HTTP library.

### 11.3 Using trait objects by default

Rust generics are often sufficient when the concrete type is known at compile time.

Use dynamic dispatch when runtime flexibility is genuinely required.

### 11.4 Introducing a trait for every dependency

A concrete type is perfectly reasonable when it represents a stable implementation and there is no meaningful need for substitution.

Abstraction should have a purpose.

### 11.5 Hiding dependencies in global state

Global dependencies make relationships harder to see and can complicate testing and concurrency.

Prefer explicit dependencies when practical.

### 11.6 Ignoring ownership when injecting dependencies

A dependency may be owned, borrowed, or shared.

Choose the relationship deliberately instead of introducing `Arc<Mutex<T>>` automatically.

### 11.7 Treating test doubles as proof of correctness

A fake implementation is useful only when it preserves the contract that matters.

A test that passes against an unrealistic fake may still fail in production.

---

## 12. Exercises

### Exercise 1: Design a notification interface

A user-registration application currently sends HTTP requests directly from its registration function.

Create a `WelcomeNotifier` trait and an implementation that records notifications.

Explain which responsibilities belong to the registration policy and which belong to the notifier.

### Exercise 2: Build a fake clock

Create a `Clock` trait and two implementations:

- a system clock;
- a fixed clock.

Use the fixed clock to test a session-expiration policy without waiting for real time to pass.

Explain why a wall-clock source and a monotonic clock are not necessarily interchangeable.

### Exercise 3: Apply dependency inversion

Create a registration policy that depends on a `UserRepository` trait.

Implement the repository using a `HashSet`.

Then explain how a database-backed implementation could provide the same capability without changing the registration policy.

### Exercise 4: Generics or trait objects?

Create two versions of a notification dispatcher:

1. one using generics;
2. one using `Box<dyn WelcomeNotifier>`.

Explain how their dispatch behaviour differs and identify a situation where runtime selection would be useful.

### Exercise 5: Replace a trait with a closure

Create a function that accepts one callback for saving a record.

Implement it using a generic closure parameter.

Then compare this design with a trait-based implementation.

Which approach communicates the requirement more clearly?

### Exercise 6: Create a composition root

Build a small application containing:

- a registration policy;
- a user repository;
- a notification provider;
- a clock.

Construct the dependencies in `main` and supply them to the application components.

Keep concrete infrastructure details out of the registration policy.

### Exercise 7: Identify unnecessary abstraction

Consider a pure function that converts a string to lowercase.

Would you create a trait around it so that tests can substitute another implementation?

Explain why or why not.

Then identify a different operation in an application where an interface would provide a meaningful architectural boundary.

---

## 13. Chapter summary

Interfaces describe capabilities and the contracts that consumers can rely on.

In Rust, traits are a major mechanism for expressing these capabilities, but functions and closures can also provide useful boundaries.

Dependency inversion separates high-level policy from low-level implementation details. Both sides communicate through abstractions rather than tightly coupling application rules to infrastructure.

Dependency injection supplies the dependencies a component requires. Constructor injection and explicit function parameters make those relationships visible.

Rust provides several ways to express these relationships:

- traits describe shared capabilities;
- generics enable static dispatch;
- trait objects enable dynamic dispatch;
- closures provide lightweight injectable operations;
- constructors make dependencies explicit;
- ownership and borrowing define resource relationships;
- composition roots assemble concrete implementations into a running application.

The goal is not to abstract every dependency. The goal is to create boundaries where they provide genuine value.

A good interface makes a requirement clear. A good dependency structure keeps implementation decisions from spreading throughout the application.

The next chapter moves toward the broader organization of software into layers and architectural boundaries, building on the separation between application policy and infrastructure introduced here.