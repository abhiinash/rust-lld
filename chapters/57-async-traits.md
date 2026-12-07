# Chapter 57

# Async Traits and Component Architecture

## Learning objectives

By the end of this chapter, you should be able to:

- build asynchronous component interfaces using Rust traits;
- understand how `async fn` is represented through futures;
- distinguish native async traits from boxed-future interfaces;
- choose between static and dynamic dispatch for asynchronous components;
- explain why `Send` requirements apply to futures as well as component types;
- understand the limitations of async trait objects;
- isolate asynchronous I/O adapters from synchronous application logic;
- select an appropriate approach for public APIs, multithreaded runtimes, and extensible component architectures.

## 1. Why asynchronous component interfaces matter

Consider an application that retrieves user information from a repository.

The application might use several possible storage implementations:

- an in-memory repository;
- a database repository;
- a remote HTTP service;
- a cached repository that delegates to another implementation.

The application should not need to know how each repository performs its work.

A synchronous interface might look like this:

```rust
trait Repository {
    fn find(&self, id: u64) -> Result<String, String>;
}
```

This works when the operation can complete immediately.

However, retrieving data from a database or remote service may involve waiting for network communication, disk access, or another asynchronous operation.

Blocking a thread while waiting for such work can waste resources, especially in applications handling many simultaneous requests.

An asynchronous interface allows the operation to return a future representing work that may complete later.

The application can await that future without requiring the current thread to remain blocked.

This introduces an architectural question:

**How can an application define asynchronous capabilities without coupling its business logic to a particular I/O implementation or runtime?**

Async traits provide one way to express these capabilities.

## 2. Understanding futures before async traits

Rust's asynchronous programming model is built around the `Future` trait.

A future represents a value that may become available later.

Conceptually, a future can be:

- pending because its work is not complete;
- ready because its result is available.

The core interface is:

```rust
use std::future::Future;

pub trait Future {
    type Output;

    fn poll(
        self: std::pin::Pin<&mut Self>,
        cx: &mut std::task::Context<'_>,
    ) -> std::task::Poll<Self::Output>;
}
```

The actual standard-library definition includes additional details, but these are the essential components.

A future is not necessarily a running background task.

Creating a future usually constructs a value describing work. An executor drives that future by polling it until it completes or needs to be polled again.

For example:

```rust
async fn fetch_user(id: u64) -> String {
    format!("User {id}")
}
```

Calling `fetch_user(10)` creates a future. It does not independently start a thread or guarantee that the operation is already running.

An executor is responsible for driving the future.

This distinction matters architecturally:

- `async` describes operations that may suspend.
- A future represents the pending computation.
- An executor schedules and polls futures.
- An asynchronous runtime may provide additional facilities such as timers, networking, task spawning, and I/O integration.

Rust's standard library provides the `Future` abstraction, but it does not provide a complete general-purpose asynchronous runtime.

## 3. Native async functions in traits

Modern stable Rust supports `async fn` directly in trait definitions.

This capability was stabilized in Rust 1.75.

Consider a repository interface:

```rust
trait Repository {
    async fn find(
        &self,
        id: u64,
    ) -> Result<String, String>;
}
```

An implementation can provide its own asynchronous behavior:

```rust
struct MemoryRepository;

impl Repository for MemoryRepository {
    async fn find(
        &self,
        id: u64,
    ) -> Result<String, String> {
        Ok(format!("User {id}"))
    }
}
```

The interface describes what the repository does without prescribing how it retrieves the information.

A database-backed implementation could perform an asynchronous query. An HTTP-backed implementation could make a network request. The application can depend on the same capability.

### 3.1 How async functions are represented

An async function is conceptually transformed into a function returning an opaque future.

For example:

```rust
async fn find_user(id: u64) -> String {
    format!("User {id}")
}
```

Conceptually resembles:

```rust
use std::future::Future;

fn find_user(
    id: u64,
) -> impl Future<Output = String> {
    async move {
        format!("User {id}")
    }
}
```

The returned future has a concrete compiler-generated type, but callers generally do not need to name that type.

The same idea applies to async methods in traits.

This is closely related to return-position `impl Trait` in traits, often abbreviated as RPITIT.

The compiler can generate different future types for different implementations while preserving a common interface.

### 3.2 Using the trait generically

A generic application service can work with any repository implementation:

```rust
trait Repository {
    async fn find(
        &self,
        id: u64,
    ) -> Result<String, String>;
}

async fn load_user<R: Repository>(
    repository: &R,
    id: u64,
) -> Result<String, String> {
    repository.find(id).await
}
```

The application depends on the repository capability, not on a specific database or network client.

This is an example of static dispatch through generics.

The compiler knows the concrete repository type at the call site and can generate an appropriate implementation.

For many applications, this is the simplest and most efficient starting point.

## 4. Native async traits and the `Send` question

Chapter 55 introduced `Send` and `Sync` as concurrency guarantees.

Those guarantees also matter in asynchronous applications.

A future can hold values across suspension points. Those values become part of the future's internal state.

If a future needs to move between threads, its state must be safe to transfer between threads. In that situation, the future needs to implement `Send`.

Consider a multithreaded executor that may schedule a task on different worker threads.

If the task contains a future that is not `Send`, the executor cannot freely move that future between threads.

This creates an important distinction:

- A service type implementing `Send` can have its ownership transferred between threads.
- A service type implementing `Sync` can be shared through references between threads.
- A future implementing `Send` can itself be transferred between threads.

These are related but separate requirements.

### 4.1 Why a native async trait may not provide the required future bound

Consider:

```rust
trait Repository: Send + Sync {
    async fn find(
        &self,
        id: u64,
    ) -> Result<String, String>;
}
```

The trait requires the repository implementation to be `Send + Sync`.

However, those bounds do not automatically require the future returned by `find` to be `Send`.

A method may create a future that captures state which cannot safely move between threads.

For a public interface intended to work with multithreaded executors, the returned future's `Send` requirement should be considered explicitly.

This is particularly important because adding such a requirement later can be a breaking API change.

## 5. Expressing a Send future with return-position `impl Future`

One approach is to write the future return type explicitly:

```rust
use std::future::Future;

trait Repository: Send + Sync {
    fn find(
        &self,
        id: u64,
    ) -> impl Future<Output = Result<String, String>> + Send;
}
```

The interface now requires the returned future to implement `Send`.

An implementation can still use async syntax:

```rust
struct MemoryRepository;

impl Repository for MemoryRepository {
    async fn find(
        &self,
        id: u64,
    ) -> Result<String, String> {
        Ok(format!("User {id}"))
    }
}
```

The async implementation is compatible with the declared future return type when its generated future satisfies the required bounds.

This approach uses native Rust features and avoids requiring a boxed future for every call.

### 5.1 Why public API design requires care

A public trait is a contract used by other developers.

If a trait does not require its returned futures to be `Send`, consumers cannot generally add that missing guarantee later without changing the contract.

For example, a library user may want to spawn the operation on a multithreaded executor. The future must satisfy the executor's requirements.

This is why public asynchronous interfaces should make deliberate decisions about:

- whether the returned future must be `Send`;
- whether the trait needs to support dynamic dispatch;
- whether implementations should be generic over other components;
- which Rust versions the library supports.

For libraries that need both `Send` and non-`Send` variants, the ecosystem includes tools such as `trait_variant`, which can generate variants with different future bounds.

Do not add `Send` indiscriminately. A single-threaded application or executor may have no need for that restriction.

## 6. Why native async traits do not automatically support trait objects

Rust supports trait objects through dynamic dispatch:

```rust
Box<dyn Repository>
```

This allows a program to store different concrete implementations behind a common interface.

However, a trait containing a native `async fn` is not currently dyn-compatible.

The reason is that an async method returns an opaque future type.

Each implementation can produce a different concrete future type, and the trait-object interface does not directly expose a single concrete return type that can be used through a vtable.

Consider:

```rust
trait Repository {
    async fn find(&self, id: u64) -> Result<String, String>;
}
```

The following is not supported:

```rust
// Not valid for a trait containing this native async method:
//
// let repository: Box<dyn Repository> = ...;
```

This does not mean that async traits are unusable. It means the native async trait approach and dynamic dispatch are separate design choices.

If an application needs to store heterogeneous implementations behind a trait object, it needs an interface with a dyn-compatible method signature.

The next sections explore two ways to achieve that.

## 7. Async trait objects with boxed futures

A future can be represented using a pinned boxed trait object:

```rust
use std::future::Future;
use std::pin::Pin;

type BoxFuture<'a, T> =
    Pin<Box<dyn Future<Output = T> + Send + 'a>>;
```

This type describes a future that:

- produces a value of type `T`;
- can be transferred between threads because it is `Send`;
- is pinned behind a heap allocation;
- may borrow data for lifetime `'a`.

A dyn-compatible repository interface can now be written:

```rust
trait AsyncRepository: Send + Sync {
    fn find<'a>(
        &'a self,
        id: u64,
    ) -> BoxFuture<'a, Result<String, String>>;
}
```

An implementation can construct the boxed future:

```rust
struct MemoryRepository;

impl AsyncRepository for MemoryRepository {
    fn find<'a>(
        &'a self,
        id: u64,
    ) -> BoxFuture<'a, Result<String, String>> {
        Box::pin(async move {
            Ok(format!("User {id}"))
        })
    }
}
```

Now the interface can be used through a trait object:

```rust
fn create_repository() -> Box<dyn AsyncRepository> {
    Box::new(MemoryRepository)
}
```

The application can store an implementation without knowing its concrete type.

### 7.1 Why boxing is necessary here

The boxed future provides a uniform return representation.

Instead of exposing the concrete future type generated by each implementation, the method returns a pointer to a future implementing the `Future` trait.

This introduces costs:

- heap allocation for the boxed future;
- dynamic dispatch when polling the future;
- additional indirection.

These costs may be acceptable when flexibility and dynamic component registration are more important than avoiding allocation.

They should not be treated as automatically problematic. The right choice depends on the application and workload.

### 7.2 Why `Pin` appears in the return type

The `Future` trait's `poll` method takes a pinned mutable reference.

Some future implementations rely on their internal state remaining at a stable memory address after pinning.

`Pin<Box<dyn Future<...>>>` provides a convenient way to store and return a dynamically dispatched future while respecting that requirement.

Chapter 54 introduced pinning and the constraints behind it. Here, the important point is that boxed asynchronous interfaces commonly combine heap allocation, dynamic dispatch, and pinning.

## 8. Using the `async-trait` crate

Manually writing boxed-future return types can become repetitive.

The ecosystem provides the `async-trait` crate, which offers an attribute macro for asynchronous trait methods.

A simplified example looks like this:

```rust
use async_trait::async_trait;

#[async_trait]
trait Repository: Send + Sync {
    async fn find(
        &self,
        id: u64,
    ) -> Result<String, String>;
}

struct MemoryRepository;

#[async_trait]
impl Repository for MemoryRepository {
    async fn find(
        &self,
        id: u64,
    ) -> Result<String, String> {
        Ok(format!("User {id}"))
    }
}
```

The macro transforms the async trait methods into a form based on boxed futures.

This allows the trait to be used with dynamic dispatch in situations where the native async trait method would not be dyn-compatible.

For example:

```rust
let repository: Box<dyn Repository> =
    Box::new(MemoryRepository);
```

### 8.1 What the macro changes

The macro provides a convenient interface, but it does not make the underlying implementation free of trade-offs.

Its conventional transformation uses boxed futures, introducing allocation and dynamic dispatch overhead.

It also has options for controlling `Send` requirements, which matter when the interface is intended for different executor models.

Use the crate when its compatibility and dynamic-dispatch benefits justify the abstraction.

Do not add it automatically to every project simply because the project uses async functions.

Native async traits are stable and should be evaluated first when their limitations do not conflict with the design.

## 9. Choosing between the three approaches

There are three common approaches to asynchronous trait interfaces.

| Approach | Main advantage | Main limitation |
|---|---|---|
| Native `async fn` in traits | Simple syntax and no mandatory boxing | Not dyn-compatible; future `Send` bounds need consideration |
| Explicit `impl Future + Send` | Can express future bounds without boxing | Still uses opaque return types and is not dyn-compatible |
| Boxed futures | Supports dyn-compatible asynchronous interfaces | Allocation and dynamic dispatch overhead |

The decision should follow the component's requirements.

### Prefer native async traits when:

- implementations are known through generics;
- static dispatch is acceptable;
- the API does not need `dyn Trait`;
- the future's concurrency requirements are understood.

### Prefer explicit future return types when:

- the returned future needs an explicit `Send` bound;
- the trait is part of a public API;
- native syntax does not express the required future constraints clearly.

### Prefer boxed futures when:

- the application needs heterogeneous implementations behind trait objects;
- runtime registration is important;
- dynamic dispatch is part of the architecture;
- allocation costs are acceptable.

The important point is that these are alternative interface designs, not competing definitions of asynchronous programming.

## 10. Async component architecture

Asynchronous programming should not force every part of an application to become asynchronous.

Consider a notification service.

It may need to:

1. Validate a notification.
2. Select a delivery channel.
3. Format a message.
4. Send the message through an external service.
5. Record the delivery result.

Not every step needs asynchronous execution.

Validation, formatting, and channel selection can often remain ordinary synchronous functions.

Network communication is the part that naturally requires asynchronous I/O.

A useful architecture separates these responsibilities:

<escape>
Application service
       |
       v
Domain rules and validation
       |
       v
Async notification interface
       |
       +---------------------+
       |                     |
       v                     v
   Email adapter         HTTP adapter
       |                     |
       v                     v
   Email provider       Remote API
</escape>

The application service coordinates the operation.

The domain logic defines what should happen.

The asynchronous interface describes an external capability.

Adapters implement that capability using concrete I/O mechanisms.

This resembles the ports-and-adapters architecture discussed in Chapter 38.

The important distinction is that asynchronous execution belongs where waiting is necessary, not automatically everywhere in the application.

## 11. Keeping the functional core synchronous

A useful design principle is to keep pure state transitions synchronous.

For example:

```rust
struct Notification {
    recipient: String,
    message: String,
}

fn validate(
    notification: &Notification,
) -> Result<(), String> {
    if notification.recipient.trim().is_empty() {
        return Err("recipient is required".into());
    }

    if notification.message.trim().is_empty() {
        return Err("message is required".into());
    }

    Ok(())
}
```

This function does not need to be async.

It performs deterministic validation and returns immediately.

The external delivery operation can be asynchronous:

```rust
trait NotificationSender {
    async fn send(
        &self,
        notification: Notification,
    ) -> Result<(), String>;
}
```

An application service can combine both:

```rust
async fn deliver<S: NotificationSender>(
    sender: &S,
    notification: Notification,
) -> Result<(), String> {
    validate(&notification)?;

    sender.send(notification).await
}
```

The application service coordinates synchronous validation and asynchronous delivery.

This keeps domain logic easier to test and prevents unnecessary propagation of async through unrelated functions.

### 11.1 Why not make everything async?

An async function introduces a future type and changes how the function is executed.

Making every function async can:

- spread asynchronous requirements through otherwise synchronous code;
- complicate testing;
- make interfaces harder to reuse;
- introduce unnecessary future construction;
- couple pure logic to an asynchronous execution model.

An async function is appropriate when its implementation needs to suspend while waiting for an operation.

It is not a general replacement for ordinary functions.

## 12. Error handling at asynchronous boundaries

Asynchronous operations can fail for reasons that synchronous domain functions do not encounter.

A repository might fail because:

- a database connection is unavailable;
- a network request times out;
- a remote service rejects the request;
- data cannot be decoded;
- a resource has been closed.

A component interface should communicate these failures through its result type.

For example:

```rust
#[derive(Debug)]
enum RepositoryError {
    NotFound,
    Unavailable,
    InvalidData,
}
```

An asynchronous repository could return:

```rust
trait Repository {
    async fn find(
        &self,
        id: u64,
    ) -> Result<String, RepositoryError>;
}
```

The application layer can then decide how those errors affect its own behavior.

A database adapter might translate a database-specific error into `RepositoryError::Unavailable`.

The application does not need to understand the database driver's internal error types.

This is another reason to use component boundaries: they prevent infrastructure-specific details from spreading through the entire codebase.

### 12.1 Timeouts and retries

A timeout is not simply an error returned by a function. It also affects the lifecycle of the asynchronous operation.

Similarly, retrying a failed operation is not always safe.

For example, retrying a read request may be harmless, while retrying a payment operation without an idempotency strategy could produce duplicate charges.

The component that owns the retry policy should understand the operation's semantics.

Do not place generic retries inside every adapter without considering whether repeating the operation is safe.

Chapter 41 covers error handling as an architectural concern. Chapter 58 examines cancellation and resource lifecycle, which become particularly important when asynchronous operations are interrupted.

## 13. Testing asynchronous components

An asynchronous interface should be testable without depending on a real database or external service.

A fake implementation can return a predetermined result.

For example:

```rust
struct FakeRepository;

impl FakeRepository {
    async fn find(
        &self,
        id: u64,
    ) -> Result<String, String> {
        Ok(format!("Fake user {id}"))
    }
}
```

A more complete test setup would implement the same repository trait used by the application and inject the fake into the service.

The test can then focus on application behavior without making network requests.

For an asynchronous runtime, tests can use its test support to drive futures.

The exact test attribute and runtime setup depend on the runtime selected by the application.

The important architectural principle is that the application service should not need a production database or network connection merely to test its business rules.

### 13.1 What to test

For an asynchronous repository boundary, useful tests include:

- successful retrieval;
- missing records;
- infrastructure failures;
- error translation;
- timeout behavior;
- retry behavior where applicable;
- cancellation behavior.

Cancellation deserves special attention because dropping a future can interrupt an operation before it completes.

A component must not assume that every started asynchronous operation will always reach its normal completion path.

Chapter 58 examines that lifecycle problem in detail.

## 14. Common mistakes

### Mistake 1: Assuming async traits are dynamically dispatchable

Native async methods in traits are stable, but they do not currently make the trait dyn-compatible.

Use generic dispatch or an appropriate boxed-future interface when dynamic dispatch is required.

### Mistake 2: Confusing a `Send` service with a `Send` future

A service implementing `Send + Sync` does not automatically guarantee that every future it returns is `Send`.

The future's captured state matters independently.

### Mistake 3: Adding `async-trait` without understanding its cost

The macro is useful, especially for trait objects and compatibility requirements.

However, its boxed-future approach has allocation and dynamic-dispatch costs.

Choose it because the architecture needs those properties.

### Mistake 4: Making pure functions async

Not every function in an async application needs to return a future.

Keep validation, transformations, and pure domain logic synchronous when they do not need to suspend.

### Mistake 5: Coupling application logic to a runtime

A repository interface should describe the capability the application needs.

It should not require the application service to understand the details of a particular executor or networking library unless those details are genuinely part of the contract.

### Mistake 6: Ignoring cancellation

An asynchronous operation may be dropped before completion.

A design that assumes every operation runs to completion can mishandle resources and partially completed work.

Cancellation is a lifecycle concern and must be considered at the component boundary.

## 15. Exercises

1. **Implement an async repository adapter.**  
   Define a repository trait and provide an in-memory implementation. Write an application function that awaits the repository without depending on its concrete implementation.

2. **Compare native and boxed-future traits.**  
   Implement two interfaces for the same repository capability: one using native async methods and another returning a boxed future. Explain the dispatch and allocation trade-offs.

3. **Add `Send` futures for a runtime.**  
   Design an asynchronous interface whose returned futures must be `Send`. Explain why the service's own `Send + Sync` bounds do not automatically provide that guarantee.

4. **Identify a pure core function.**  
   Take an application operation that includes validation, transformation, and external I/O. Separate the synchronous domain logic from the asynchronous adapter. Explain why each part belongs where you placed it.

5. **Test cancellation in a fake adapter.**  
   Create or describe a fake asynchronous adapter whose operation can remain pending. Test what happens when the operation is cancelled before completion. Identify which resources need cleanup and which component owns that responsibility.

## Chapter summary

Async traits allow Rust components to define asynchronous capabilities through interfaces.

Native `async fn` in traits has been stable since Rust 1.75. It provides a convenient way to define asynchronous behavior while retaining the benefits of generic dispatch. However, native async trait methods are not currently dyn-compatible.

When a public interface needs a `Send` future, that requirement must be expressed deliberately. When dynamic dispatch is necessary, boxed futures provide a common return representation. The `async-trait` crate offers a convenient macro-based approach to that design, with allocation and dispatch trade-offs.

At the architectural level, asynchronous behavior belongs primarily at boundaries that perform operations such as database access, network communication, and other forms of I/O. Pure validation and domain state transitions should remain synchronous when possible.

A well-designed asynchronous component makes its execution requirements, future bounds, error behavior, and resource responsibilities explicit.

The next chapter examines cancellation and resource lifecycle: what happens when an asynchronous operation is interrupted, which component owns cleanup, and how Rust's ownership and `Drop` mechanisms interact with asynchronous work.

## References

1. The Rust Async Working Group, Announcing async fn and return-position impl Trait in traits — stabilization, public API design, and Send considerations.
2. 
3. The Rust Reference, Dyn compatibility — why native async methods prevent ordinary trait-object dispatch.
4. 
5. The Rust RFC Book, RFC 3185: Static async fn in traits — language design and static dispatch.
6. 
7. The async-trait crate, Documentation — boxed-future transformation, dynamic dispatch, and non-Send futures.
8. 
9. The Rust Book, Futures and async syntax — futures, async functions, and execution fundamentals.