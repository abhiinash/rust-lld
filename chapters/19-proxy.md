

# Chapter 19

# Proxy: Controlling Access, Cost, or Distribution

## Learning objectives

By the end of this chapter, you should be able to:

- distinguish lazy, protection, caching, and remote proxies;
- understand why a proxy preserves the interface of the component it represents;
- implement proxy wrappers using Rust traits and composition;
- control when expensive resources are initialized;
- enforce access policies at an appropriate boundary;
- represent network latency, timeouts, and remote failures honestly;
- design cache invalidation and concurrency policies;
- preserve ownership and resource-lifecycle semantics;
- distinguish Proxy from Decorator;
- recognise when an additional proxy layer creates unnecessary complexity.

## 1. The problem: controlling access to an object

Imagine a document editor that displays hundreds of images.

Some images are small thumbnails. Others are full-resolution photographs several megabytes in size.

When the document opens, should the application load every full-resolution image immediately?

Probably not.

The user might never open most of those images. Loading everything immediately wastes memory, increases startup time, and performs work that may never be needed.

We want an object that behaves like an image from the caller's perspective but delays the expensive loading operation until the image is actually requested.

Consider another situation: a service stores confidential documents. Not every user should be allowed to read every document. We want to control access before the underlying storage component is accessed.

Or imagine an application communicating with a remote pricing service. The caller should be able to use a familiar interface, while the implementation handles network communication and its associated failures.

These situations have a common design pressure:

**We want to control how another component is accessed without requiring every caller to understand the access mechanism.**

The Proxy pattern addresses this problem.

## 2. Understanding the Proxy pattern

A proxy is an object that represents another object and controls access to it.

The proxy and the underlying component generally expose the same interface. A caller interacts with the proxy as though it were interacting with the real component.

Conceptually:

```text
              Client
                |
                v
              Proxy
                |
        Access / Control
                |
                v
          Real Subject
```

The proxy may:

- delay the creation of the real object;
- check whether an operation is permitted;
- cache results;
- communicate with a remote service;
- control access to an expensive resource;
- monitor or restrict operations.

The underlying component remains responsible for its actual work. The proxy manages how that component is reached.

### 2.1 The shared interface

Consider a simple image interface:

```rust
trait Image {
    fn dimensions(&self) -> (u32, u32);
}
```

A real image and a proxy can both implement this trait.

```rust
struct LocalImage {
    width: u32,
    height: u32,
}

impl Image for LocalImage {
    fn dimensions(&self) -> (u32, u32) {
        (self.width, self.height)
    }
}
```

The caller can use an `Image` without needing to know whether the implementation is a real image or a proxy.

This interface compatibility is central to the pattern.

The proxy does not need to expose its internal loading mechanism, authorization checks, or cache implementation.

### 2.2 Why not put everything inside the real object?

It is possible to add lazy loading, authorization, caching, and network handling directly to the underlying component.

However, that can mix several independent responsibilities.

For example, an image representation should not necessarily be responsible for deciding whether a user is authorized to view it.

Similarly, a database repository should not necessarily be responsible for implementing every caching policy required by every consumer.

A proxy can keep these access-related responsibilities separate.

That does not mean every concern always deserves a separate wrapper. The goal is to isolate a meaningful access policy, not to create layers for their own sake.

## 3. Lazy proxy: delaying expensive initialization

A lazy proxy postpones the creation or loading of a resource until it is actually needed.

Return to the image example.

The document may contain hundreds of image references, but the application only needs to load an image when the user requests its dimensions or displays it.

We can use `OnceLock` to initialize the image on its first access.

### 3.1 A lazy image proxy

```rust
use std::sync::OnceLock;

#[derive(Debug, Clone)]
enum ImageError {
    NotFound,
    InvalidFormat,
}

struct LocalImage {
    width: u32,
    height: u32,
}

impl LocalImage {
    fn load(path: &str) -> Result<Self, ImageError> {
        println!("Loading image: {path}");

        // Simplified placeholder for actual file decoding.
        if path.is_empty() {
            return Err(ImageError::NotFound);
        }

        Ok(Self {
            width: 1920,
            height: 1080,
        })
    }

    fn dimensions(&self) -> (u32, u32) {
        (self.width, self.height)
    }
}

trait Image {
    fn dimensions(&self) -> Result<(u32, u32), ImageError>;
}

struct LazyImage {
    path: String,
    loaded: OnceLock<Result<LocalImage, ImageError>>,
}

impl LazyImage {
    fn new(path: impl Into<String>) -> Self {
        Self {
            path: path.into(),
            loaded: OnceLock::new(),
        }
    }
}

impl Image for LazyImage {
    fn dimensions(&self) -> Result<(u32, u32), ImageError> {
        let result = self.loaded.get_or_init(|| {
            LocalImage::load(&self.path)
        });

        match result {
            Ok(image) => Ok(image.dimensions()),
            Err(error) => Err(error.clone()),
        }
    }
}
```

The important component is:

```rust
OnceLock<Result<LocalImage, ImageError>>
```

It represents a value that will be initialized once.

The first call to `dimensions()` triggers the initialization closure. Later calls reuse the stored result.

In this example, the result of loading is stored as well. That means a failed initialization is also remembered.

This is an intentional policy choice.

If loading fails because a temporary file or resource is unavailable, permanently remembering that failure may be undesirable. A retryable lazy resource needs a different initialization strategy.

### 3.2 Why use `OnceLock`?

`OnceLock<T>` is useful when a value should be initialized once and then shared through immutable access.

Its `get_or_init()` method:

1. checks whether the value has already been initialized;
2. runs the supplied initialization closure if necessary;
3. stores the result;
4. returns a reference to the stored value.

It is particularly useful for expensive initialization that should happen at most once.

A lazy proxy can therefore avoid performing work during construction.

```rust
let image = LazyImage::new("cover.png");
```

Creating the proxy does not load the image.

The actual work begins when the caller requests an operation that needs the image.

### 3.3 Lazy loading and resource failure

A lazy proxy should not hide loading errors.

Suppose the file is missing. The caller needs to know that the requested image could not be loaded.

Returning default dimensions such as `(0, 0)` might make the program appear to work while silently losing the actual failure.

The interface should express the possibility of failure:

```rust
fn dimensions(&self) -> Result<(u32, u32), ImageError>;
```

The broader lesson is that a proxy may delay an operation, but it should preserve the operation's meaningful failure semantics.

### 3.4 When lazy proxies are useful

Lazy proxies are useful for:

- large images;
- database connections;
- expensive configuration loading;
- remote resources;
- large document sections;
- model or asset loading;
- application components that may never be used.

They are less useful when initialization is cheap, almost every resource is immediately accessed, or delaying initialization makes error handling unnecessarily complicated.

## 4. Protection proxy: controlling access

A protection proxy checks whether an operation is allowed before forwarding it to the underlying component.

Imagine a secret store containing sensitive configuration values.

The underlying store can read a secret, but not every caller should have permission to do so.

We can define an interface:

```rust
trait SecretStore {
    fn read(&self, key: &str) -> Result<String, StoreError>;
}
```

A real implementation might read from encrypted storage, a database, or a remote secret manager.

A protection proxy can check authorization before forwarding the operation.

### 4.1 A basic protection proxy

```rust
#[derive(Debug)]
enum StoreError {
    NotFound,
    Forbidden,
    StorageFailure,
}

#[derive(Clone)]
struct AccessContext {
    actor_id: u64,
    tenant_id: u64,
    permissions: Vec<Permission>,
}

#[derive(Clone, PartialEq, Eq)]
enum Permission {
    ReadSecrets,
    WriteSecrets,
}

trait SecretStore {
    fn read(&self, key: &str) -> Result<String, StoreError>;
}

trait Authorizer {
    fn can_read(
        &self,
        context: &AccessContext,
        key: &str,
    ) -> bool;
}

struct ProtectedStore<S, A> {
    inner: S,
    authorizer: A,
    context: AccessContext,
}

impl<S, A> SecretStore for ProtectedStore<S, A>
where
    S: SecretStore,
    A: Authorizer,
{
    fn read(&self, key: &str) -> Result<String, StoreError> {
        if !self.authorizer.can_read(&self.context, key) {
            return Err(StoreError::Forbidden);
        }

        self.inner.read(key)
    }
}
```

The proxy receives the request and checks the authorization policy before forwarding it.

The underlying store does not need to know how the application determines whether a caller is permitted to read a particular secret.

### 4.2 Why use an access context?

The original chapter uses a role string such as `"admin"`.

That is useful for illustrating a simple permission check, but real authorization usually needs more context.

Consider a multi-tenant application.

Two users may both have an administrative role, but one administrator should not automatically be able to access another tenant's secrets.

A meaningful authorization decision may depend on:

- actor identity;
- tenant identity;
- requested resource;
- requested operation;
- ownership;
- permissions;
- environmental conditions.

This is why the example uses an `AccessContext` instead of scattering string comparisons throughout the proxy.

### 4.3 Authorization belongs at the correct boundary

A protection proxy is useful as an access-control boundary, but it should not be the only place where the application's security model exists.

The domain should still represent actors, permissions, and relevant invariants clearly.

For example, a domain operation that transfers ownership of a resource may need to verify that the actor is allowed to perform that transition.

The proxy can enforce access to the underlying store, but it should not replace domain-level authorization rules.

Also, callers must not be allowed to construct arbitrary trusted `AccessContext` values. The context should be created from authenticated application state.

A protection proxy is only as trustworthy as the identity and permission information supplied to it.

## 5. Remote proxy: representing a network service

A remote proxy represents an object that exists outside the current process.

The caller interacts with a local interface, while the proxy communicates with a remote service.

Imagine a product application that needs to retrieve prices from a pricing service.

The application can define:

```rust
trait PriceLookup {
    fn price(&self, sku: &str) -> Result<u64, PriceError>;
}
```

A local implementation might read prices from memory.

A remote implementation might send an HTTP request to another service.

Both can implement the same trait.

### 5.1 A remote proxy abstraction

```rust
#[derive(Debug)]
enum PriceError {
    InvalidSku,
    Timeout,
    Unavailable,
    RemoteFailure,
}

trait PriceLookup {
    fn price(&self, sku: &str) -> Result<u64, PriceError>;
}

trait PriceTransport {
    fn fetch_price(
        &self,
        sku: &str,
    ) -> Result<u64, PriceError>;
}

struct HttpPriceProxy<T> {
    transport: T,
}

impl<T: PriceTransport> PriceLookup for HttpPriceProxy<T> {
    fn price(&self, sku: &str) -> Result<u64, PriceError> {
        if sku.is_empty() {
            return Err(PriceError::InvalidSku);
        }

        self.transport.fetch_price(sku)
    }
}
```

The `PriceTransport` trait represents the lower-level communication mechanism.

The `HttpPriceProxy` provides the application's `PriceLookup` interface and delegates network communication to its transport dependency.

The actual HTTP implementation is intentionally left out of this example. A production transport would use an HTTP client and map its errors into the application's error model.

### 5.2 Why does the remote proxy look local?

The caller can simply write:

```rust
let price = lookup.price("SKU-42")?;
```

It does not need to know how to construct an HTTP request, serialize a payload, or parse a response.

However, there is a critical difference between a local object and a remote object.

A local method call generally executes within the current process.

A remote method call may involve:

1. request construction;
2. serialization;
3. network transmission;
4. remote processing;
5. response transmission;
6. deserialization;
7. error mapping.

The remote service may also be unavailable, slow, overloaded, or unreachable.

The proxy hides the communication mechanics, but it must not hide their consequences.

### 5.3 Latency and timeout

Network operations may take significantly longer than ordinary local method calls.

A remote proxy should have a defined timeout policy.

For example:

```rust
struct RequestOptions {
    timeout_ms: u64,
}
```

The transport can use that timeout when sending a request.

The exact implementation depends on the HTTP client or networking library being used.

The important design point is that the caller or application configuration should have a way to express the expected time boundary.

A request that waits indefinitely can exhaust threads, tasks, connections, or other resources.

### 5.4 Retry and cancellation

Retries are not automatically safe.

Suppose a remote proxy exposes:

```rust
fn charge(&self, amount: u64) -> Result<(), PaymentError>;
```

The request reaches the payment service, which successfully charges the customer. However, the response is lost.

From the caller's perspective, the request failed.

Retrying blindly could charge the customer twice.

A remote proxy needs to distinguish between operations that are safe to repeat and operations that require idempotency protection.

Possible techniques include:

- idempotency keys;
- request identifiers;
- bounded retry policies;
- retrying only known transient errors;
- deadlines;
- cancellation propagation.

Cancellation also requires care. Cancelling a local future does not necessarily undo work already accepted by a remote service.

### 5.5 Do not pretend remote calls are free

A remote proxy can provide a convenient interface, but it cannot make a distributed operation behave exactly like a local function.

The caller still needs to account for:

- latency;
- availability;
- partial failure;
- retries;
- consistency;
- resource limits;
- cancellation semantics.

This is one of the most important lessons in distributed systems design.

## 6. Cache proxy: reusing previous results

A cache proxy stores results so that repeated requests can avoid expensive operations.

Imagine a service that repeatedly retrieves product prices.

If the same product is requested hundreds of times within a short period, contacting the underlying service every time may be wasteful.

A cache proxy can return a previously stored result.

### 6.1 A basic cache proxy

```rust
use std::collections::HashMap;
use std::sync::Mutex;

trait Lookup {
    fn lookup(&self, key: &str) -> Result<u64, LookupError>;
}

#[derive(Debug)]
enum LookupError {
    NotFound,
    Unavailable,
}

struct CacheProxy<T> {
    inner: T,
    values: Mutex<HashMap<String, u64>>,
}

impl<T: Lookup> Lookup for CacheProxy<T> {
    fn lookup(&self, key: &str) -> Result<u64, LookupError> {
        if let Some(value) = self.values
            .lock()
            .unwrap()
            .get(key)
            .copied()
        {
            return Ok(value);
        }

        let value = self.inner.lookup(key)?;

        self.values
            .lock()
            .unwrap()
            .insert(key.to_owned(), value);

        Ok(value)
    }
}
```

The proxy first checks its cache.

If a value exists, it returns it.

Otherwise, it delegates the lookup to the underlying component, stores the successful result, and returns it.

The underlying component does not need to know that caching exists.

### 6.2 Why is the lock released before the lookup?

Notice that the mutex is acquired only long enough to inspect or update the map.

The underlying lookup occurs after the first lock guard has been dropped.

This is important.

If the proxy held the cache lock while performing a network request, every other caller needing the cache would have to wait for that request to finish.

That would unnecessarily serialize unrelated lookups.

It could also create deadlock risks if the underlying operation indirectly tried to access the same cache.

The general rule is:

**Do not hold a shared-state lock across slow external operations unless the design specifically requires it.**

### 6.3 Cache misses and cache failures

The example caches successful values only.

If the underlying lookup returns an error, the error is propagated and not stored.

This is one possible policy, not a universal rule.

A cache can also store:

- negative results, such as a confirmed missing record;
- selected failures for a short duration;
- partially computed values;
- stale values for availability during outages.

Each choice changes the meaning of the cache.

For example, caching a temporary network failure as a permanent result can make a recovered service appear unavailable.

Caching a missing record may also be problematic if the record is created shortly afterward.

Cache policy must reflect the semantics of the underlying data.

### 6.4 Cache invalidation

The most difficult part of caching is often deciding when a stored value becomes invalid.

Suppose the product price changes from 999 to 1099.

If the cache still contains 999, callers receive stale information.

Several strategies are possible:

**Time-to-live (TTL)**

Each entry expires after a defined duration.

**Explicit invalidation**

A write operation removes or updates the relevant cache entry.

**Version-based invalidation**

The cache stores a version or revision and checks whether the source has changed.

**Event-based invalidation**

The application receives an event indicating that a value has changed and removes the corresponding entry.

**Bounded eviction**

The cache removes entries according to a capacity or eviction policy, such as least recently used.

These strategies solve different problems. A TTL limits staleness but does not guarantee immediate consistency. Explicit invalidation can be more precise but requires reliable coordination with updates.

### 6.5 Concurrent cache misses

The previous implementation has a subtle concurrency issue.

Imagine two threads requesting the same key simultaneously:

1. Thread A checks the cache and finds nothing.
2. Thread B checks the cache and also finds nothing.
3. Both perform the underlying lookup.
4. Both store the resulting value.

The cache remains correct if the values are equivalent, but the expensive work happens twice.

This is sometimes called a cache stampede or duplicate concurrent miss.

Possible solutions include:

- per-key locks;
- single-flight request coordination;
- storing in-progress computations;
- asynchronous shared futures;
- accepting duplicate work when it is inexpensive.

Do not automatically hold one global cache lock while computing every missing value. That can prevent unrelated keys from being loaded concurrently.

### 6.6 Cache design is not just a HashMap

A production cache needs answers to several questions:

- How long can entries remain valid?
- Can missing values be cached?
- What happens when the cache reaches capacity?
- How are updates reflected?
- Can multiple threads request the same missing key?
- What happens when the underlying service fails?
- Is stale data acceptable?
- Can entries be invalidated by tenant or user?

A `HashMap` is a storage mechanism, not a complete cache policy.

## 7. Proxy and resource ownership

A proxy often represents an object that owns an expensive resource.

Examples include:

- database connections;
- file handles;
- sockets;
- remote sessions;
- large decoded images;
- memory-mapped files.

The proxy must preserve the resource's lifecycle.

For example, a lazy connection proxy should not create a new connection every time a method is called if the intended behaviour is to initialize one connection and reuse it.

Likewise, dropping the proxy should have a well-defined effect on the resource it owns.

### 7.1 Owned proxy

A simple proxy can own its underlying object:

```rust
struct LoggingProxy<T> {
    inner: T,
}
```

When the proxy is dropped, its owned value is dropped as well.

This is often the simplest design.

### 7.2 Borrowed proxy

A proxy can borrow an existing component:

```rust
struct BorrowedProxy<'a, T> {
    inner: &'a T,
}
```

This is useful when the proxy should not control the underlying component's lifetime.

The lifetime ensures the borrowed component outlives the proxy.

### 7.3 Shared ownership

If multiple proxies or clients need the same resource, `Arc<T>` may be appropriate.

```rust
use std::sync::Arc;

struct SharedProxy<T> {
    inner: Arc<T>,
}
```

Cloning the `Arc` creates another owner without cloning the underlying object.

For shared mutable state, a synchronization mechanism may also be required.

Choose ownership according to the intended lifecycle. Do not introduce `Arc` merely because a proxy is involved.

## 8. Proxy versus Decorator

Proxy and Decorator are closely related.

Both commonly use composition and implement the same interface as the wrapped component.

For example:

```rust
trait DataSource {
    fn read(&self, key: &str) -> Result<String, ReadError>;
}
```

A caching wrapper and a logging wrapper could both implement `DataSource`.

The structural similarity can make the patterns difficult to distinguish.

The difference lies primarily in their intent.

| Pattern | Primary intention | Typical responsibility |
|---|---|---|
| Proxy | Control access to or representation of another object | Lazy loading, authorization, remote access |
| Decorator | Add behaviour around an existing component | Logging, metrics, compression |

A proxy is concerned with access, availability, cost, or representation.

A decorator is concerned with adding optional behaviour while preserving the component's interface.

However, the boundary is not absolute.

A cache wrapper can reasonably be described as a caching decorator when the goal is to add caching behaviour to a component. It can also be viewed as a proxy when it represents the underlying component and controls access to it.

The name should communicate the design intention.

### 8.1 A practical question

Ask:

**Is this wrapper primarily controlling access to another component, or adding an independent capability around it?**

If it controls access, Proxy is a useful description.

If it adds optional behaviour, Decorator may be more appropriate.

The implementation alone does not always determine the pattern.

## 9. Choosing between proxy types

| Proxy type | Main purpose | Important design concern |
|---|---|---|
| Lazy proxy | Delay expensive initialization | Initialization errors and retry policy |
| Protection proxy | Restrict access | Identity, authorization, and tenant context |
| Remote proxy | Represent a remote component | Latency, timeouts, cancellation, and partial failure |
| Cache proxy | Reuse previous results | Invalidation, staleness, and concurrent misses |

The proxy type should follow the problem being solved.

Do not combine all four behaviours into one enormous wrapper unless the system genuinely needs that combination.

A remote cache proxy, for example, may be useful, but its responsibilities should remain understandable and independently testable.

## 10. When to use Proxy

A proxy is useful when:

- creating or loading an object is expensive;
- access must be checked before reaching a component;
- the real object exists in another process or machine;
- repeated requests can reuse cached results;
- resource creation should be delayed;
- access to an underlying resource needs controlled ownership;
- callers benefit from a stable interface while the access mechanism changes.

Common applications include:

- lazy image loading;
- database connection management;
- authorization boundaries;
- remote service clients;
- caching layers;
- filesystem abstractions;
- large document loading;
- resource pools.

## 11. When not to use Proxy

A proxy is unnecessary when:

- the underlying component is already cheap and directly accessible;
- the wrapper only forwards calls without adding a meaningful access policy;
- caching introduces more consistency problems than it solves;
- authorization is being duplicated without a clear security boundary;
- the remote abstraction hides important failure behaviour;
- resource ownership becomes more complicated than the original design;
- the application has no demonstrated need for delayed loading or controlled access.

A proxy should solve an access problem, not merely add another type to the codebase.

## 12. Common mistakes

### 1. Hiding network failures

A remote proxy should not make a remote service appear perfectly reliable.

Timeouts, unavailable services, and remote errors must remain observable.

### 2. Caching mutable values without a policy

If cached values can change, the system needs clear ownership, synchronization, and invalidation rules.

### 3. Using incomplete authorization context

A role string alone may not represent the application's actual security requirements.

Authorization may depend on actor identity, tenant, resource ownership, and operation.

### 4. Treating `Arc` as a complete synchronization solution

`Arc` makes reference counting thread-safe. It does not automatically make mutable data safe.

### 5. Holding locks across slow operations

A cache proxy should generally release its shared-state lock before performing a network request or other expensive operation.

### 6. Ignoring resource lifecycle

A proxy that owns a connection or file handle needs a clear initialization and destruction policy.

### 7. Retrying unsafe operations

A remote operation may have succeeded even if the response was lost.

Retries require idempotency or another explicit safety mechanism.

### 8. Combining unrelated policies

A single proxy that performs authorization, caching, retries, logging, and remote communication can become difficult to reason about.

Separate policies when doing so creates meaningful boundaries.

### 9. Assuming every wrapper is a proxy

A wrapper that adds behaviour is not automatically a proxy. Identify its actual intention.

## 13. Exercises

1. Build a lazy connection proxy that initializes a database connection only when the first query is executed. Define what happens if initialization fails.

2. Protect a document store using actor identity, tenant identity, and resource permissions. Explain where the access context should originate.

3. Implement a remote proxy that distinguishes invalid requests, timeouts, and unavailable services.

4. Add a cache invalidation method to the cache proxy. Decide whether invalidation is based on a key, a version, or an event.

5. Implement a TTL cache. Explain how expired entries are detected and removed.

6. Compare a cache proxy and a caching decorator. Describe a situation in which either name communicates the design more accurately.

7. Explain why two concurrent cache misses may cause duplicate underlying requests. Propose a single-flight strategy.

8. Design a remote payment proxy that uses idempotency keys and bounded retries.

9. Implement a lazy image proxy that can retry after a temporary loading failure.

10. Compare owned, borrowed, and shared ownership for a proxy that represents a database connection.

## Chapter summary

Proxy provides a controlled representation of another component.

It allows callers to interact through a familiar interface while an intermediary manages access, initialization, communication, or reuse.

The four major forms explored in this chapter are:

- **Lazy proxy:** delays expensive initialization until required.
- **Protection proxy:** checks permissions before forwarding an operation.
- **Remote proxy:** represents a component located outside the current process.
- **Cache proxy:** reuses previous results to reduce repeated work.

Rust implements proxies naturally through traits and composition. Ownership tools such as `Box`, references, `Rc`, and `Arc` determine how the underlying resource is managed. Synchronization primitives such as `Mutex` and `RwLock` help coordinate shared mutable state, but introduce their own costs.

A proxy must preserve meaningful failure and resource-lifecycle semantics. It cannot eliminate network latency, make unsafe retries safe, or automatically solve cache invalidation.

The central lesson is that Proxy controls access to an object, while keeping the caller's interface stable. The access policy should be explicit, and the additional abstraction should solve a real problem.

## Further reading

- [The Rust Book — Shared-State Concurrency](https://doc.rust-lang.org/book/ch16-03-shared-state.html)
- [Rust standard library — `OnceLock`](https://doc.rust-lang.org/std/sync/struct.OnceLock.html)
- [Rust standard library — `Arc`](https://doc.rust-lang.org/std/sync/struct.Arc.html)
- [Rust standard library — `Mutex`](https://doc.rust-lang.org/std/sync/struct.Mutex.html)
- [Rust standard library — `RwLock`](https://doc.rust-lang.org/std/sync/struct.RwLock.html)
- *Design Patterns: Elements of Reusable Object-Oriented Software* — Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides.
- *Designing Data-Intensive Applications* — Martin Kleppmann.

