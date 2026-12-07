

# Chapter 16

# Decorator: Adding Behavior Around a Core

## Learning objectives

By the end of this chapter, you should be able to:

- explain how the Decorator pattern adds behavior without changing a component's public interface;
- implement decorators using Rust generics and trait objects;
- compose multiple decorators into a processing chain;
- reason about ownership, borrowing, interior mutability, and wrapper lifetimes;
- preserve the original component's return values and error semantics;
- distinguish Decorator from Proxy, Adapter, Bridge, and middleware;
- recognise when a wrapper improves a design and when it merely adds unnecessary complexity.

## 1. The problem: adding features without multiplying implementations

Imagine that an application reads records from different sources. Initially, it only needs to retrieve data. Later, requirements begin to grow:

- cache frequently requested records;
- log every read operation;
- collect metrics about successful and failed reads;
- compress data before storing it;
- trace operations for debugging;
- retry temporary failures.

One approach is to create a separate implementation for every combination:

```text
FileSource
CachedFileSource
LoggedFileSource
CachedLoggedFileSource
CachedLoggedCompressedFileSource
LoggedCompressedRemoteSource
...
```

This becomes difficult to maintain. If there are several independent optional features, the number of possible combinations grows rapidly.

Inheritance-oriented designs often approach this problem through subclasses. Rust does not use class inheritance, but the underlying design problem still exists: how can we add optional behavior without rewriting the original component or creating a new concrete type for every combination?

The Decorator pattern addresses this problem through composition.

## 2. The core idea

A decorator is a wrapper that:

1. Holds another component.
2. Implements the same interface as that component.
3. Delegates the core operation to the wrapped component.
4. Adds behavior before or after delegation, or transforms the result in a controlled way.

The important property is that the wrapper can be used wherever the original component is expected.

Conceptually:

```text
          Caller
             |
             v
       Logging Decorator
             |
             v
       Caching Decorator
             |
             v
         File Source
```

The caller does not need to know that several layers exist. It invokes the same operation through the same interface.

The pattern is not simply about putting one object inside another. Its purpose is to add an independent responsibility while preserving the component's role.

## 3. Establishing the component interface

Start with a small data-source abstraction:

```rust
use std::cell::RefCell;
use std::collections::HashMap;

trait RecordSource {
    fn read(&self, key: &str) -> Result<Option<String>, SourceError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum SourceError {
    Unavailable,
    PermissionDenied,
    CorruptedData,
}

struct FileSource;

impl RecordSource for FileSource {
    fn read(&self, key: &str) -> Result<Option<String>, SourceError> {
        match key {
            "file:config" => Ok(Some("application configuration".to_owned())),
            "file:users" => Ok(Some("user records".to_owned())),
            "file:missing" => Ok(None),
            "file:unavailable" => Err(SourceError::Unavailable),
            _ => Ok(None),
        }
    }
}
```

The interface deliberately distinguishes three outcomes:

- `Ok(Some(value))`: a record was found;
- `Ok(None)`: the record does not exist;
- `Err(error)`: the operation failed.

This distinction matters. A decorator should not accidentally convert a missing record into an error or hide an actual failure.

The interface also gives us a stable boundary. A caller only needs to understand `RecordSource`, not the implementation details of `FileSource`.

## 4. A first decorator: logging

A logging decorator can observe an operation without changing how the underlying source retrieves data.

```rust
struct LoggingSource<T> {
    inner: T,
}

impl<T: RecordSource> RecordSource for LoggingSource<T> {
    fn read(&self, key: &str) -> Result<Option<String>, SourceError> {
        println!("Reading record: {key}");

        let result = self.inner.read(key);

        match &result {
            Ok(Some(_)) => println!("Record found"),
            Ok(None) => println!("Record not found"),
            Err(error) => println!("Read failed: {error:?}"),
        }

        result
    }
}
```

The decorator performs its own work and delegates the actual read to `inner`.

Notice that it returns `result` unchanged. It observes the outcome but does not replace it.

We can now wrap the original source:

```rust
fn main() {
    let source = LoggingSource {
        inner: FileSource,
    };

    let result = source.read("file:config");

    assert_eq!(
        result,
        Ok(Some("application configuration".to_owned()))
    );
}
```

The caller uses `read()` exactly as it would with `FileSource`.

### What makes this a decorator?

The important features are:

- `LoggingSource` implements `RecordSource`.
- It owns another value that implements `RecordSource`.
- It delegates the operation to that value.
- It adds logging around the delegated operation.

The wrapper does not need to know whether the wrapped source is a file, a database, or another decorator.

That is what makes the design composable.

## 5. A decorator that actually caches data

Logging adds an observable side effect, but caching introduces state.

A cache must remember previously retrieved values and return them on subsequent requests.

Because our `RecordSource` method takes `&self`, the decorator cannot directly mutate an ordinary `HashMap` through a shared reference. One option is interior mutability.

For this example, use `RefCell`, which allows mutation through a shared reference in a single-threaded context.

```rust
struct CachingSource<T> {
    inner: T,
    cache: RefCell<HashMap<String, Option<String>>>,
}

impl<T> CachingSource<T> {
    fn new(inner: T) -> Self {
        Self {
            inner,
            cache: RefCell::new(HashMap::new()),
        }
    }
}

impl<T: RecordSource> RecordSource for CachingSource<T> {
    fn read(&self, key: &str) -> Result<Option<String>, SourceError> {
        if let Some(cached) = self.cache.borrow().get(key).cloned() {
            println!("Cache hit: {key}");
            return Ok(cached);
        }

        println!("Cache miss: {key}");

        let result = self.inner.read(key)?;

        self.cache
            .borrow_mut()
            .insert(key.to_owned(), result.clone());

        Ok(result)
    }
}
```

The cache stores `Option<String>` values:

- `Some(value)` represents a record that was found.
- `None` represents a record that was successfully checked but did not exist.

It does not store errors. If the underlying operation fails, the `?` operator returns the error immediately, before anything is inserted into the cache.

This is a deliberate policy: a temporary failure should not become a permanent cached result.

The implementation also clones the returned value. That is necessary here because the cache owns its stored value while the caller receives an independently owned `String`.

### Testing the cache behavior

We can use a small source that counts how many times it is called:

```rust
use std::cell::Cell;

struct CountingSource {
    calls: Cell<u32>,
}

impl RecordSource for CountingSource {
    fn read(&self, key: &str) -> Result<Option<String>, SourceError> {
        self.calls.set(self.calls.get() + 1);

        Ok(Some(format!("value for {key}")))
    }
}
```

Now place it inside the cache:

```rust
fn main() {
    let source = CachingSource::new(CountingSource {
        calls: Cell::new(0),
    });

    let first = source.read("user:42");
    let second = source.read("user:42");

    assert_eq!(first, second);
    assert_eq!(source.inner.calls.get(), 1);
}
```

The first read reaches the underlying source. The second read uses the cached result.

This demonstrates something important about decorators: they can add stateful behavior while retaining the same external interface.

### Important limitations of this cache

This is an educational, single-threaded cache.

`RefCell` checks borrowing rules at runtime and will panic if incompatible borrows overlap. It is not a thread-safe synchronization mechanism.

A concurrent implementation would need a different design, such as a `Mutex<HashMap<...>>` or an `RwLock<HashMap<...>>`, with a carefully chosen locking strategy.

Real caches also need policies for:

- expiration and time-to-live;
- invalidation after updates;
- memory limits and eviction;
- concurrent cache misses;
- whether missing records should be cached;
- whether stale data is acceptable.

The Decorator pattern provides a place to implement caching. It does not solve cache correctness automatically.

## 6. Composing multiple decorators

The most useful property of Decorator is that wrappers can be combined.

For example:

```rust
let source = LoggingSource {
    inner: CachingSource::new(FileSource),
};
```

The resulting structure is:

```text
LoggingSource
      |
      v
CachingSource
      |
      v
FileSource
```

Both the logging and caching layers implement `RecordSource`. Therefore, either can wrap the other.

We could also define a metrics decorator:

```rust
use std::cell::Cell;

struct MetricsSource<T> {
    inner: T,
    reads: Cell<u64>,
    failures: Cell<u64>,
}

impl<T> MetricsSource<T> {
    fn new(inner: T) -> Self {
        Self {
            inner,
            reads: Cell::new(0),
            failures: Cell::new(0),
        }
    }
}

impl<T: RecordSource> RecordSource for MetricsSource<T> {
    fn read(&self, key: &str) -> Result<Option<String>, SourceError> {
        self.reads.set(self.reads.get() + 1);

        let result = self.inner.read(key);

        if result.is_err() {
            self.failures.set(self.failures.get() + 1);
        }

        result
    }
}
```

Now we can compose three responsibilities:

```rust
let source = MetricsSource::new(
    LoggingSource {
        inner: CachingSource::new(FileSource),
    },
);
```

The outermost decorator receives the call first.

The operation then moves inward through the chain, reaches the original source, and returns outward through each wrapper.

### Decorator order matters

Consider these two structures:

```text
Logging
   |
   v
Caching
   |
   v
FileSource
```

and:

```text
Caching
   |
   v
Logging
   |
   v
FileSource
```

In the first arrangement, logging observes every request, including cache hits. The caching layer may prevent the file source from being called.

In the second arrangement, the cache may return a result before the logging decorator is reached. Logging then observes only cache misses that reach the inner layer.

The same decorators can therefore produce different behavior depending on their order.

This is not a defect. It is a consequence of composition. The architecture must make the intended order explicit.

## 7. Generic decorators and trait-object decorators

Rust offers two common ways to represent a decorator chain.

### 7.1 Generic decorators

The previous examples use generics:

```rust
struct LoggingSource<T> {
    inner: T,
}
```

The concrete type of the wrapped component becomes part of the wrapper's type.

For example:

```rust
LoggingSource<CachingSource<FileSource>>
```

This approach uses static dispatch. The compiler knows the concrete types involved and can generate specialised code through monomorphization.

Advantages:

- no trait-object allocation is required;
- concrete types remain visible to the compiler;
- static dispatch can enable inlining;
- ownership is explicit in the type structure.

Disadvantages:

- deeply nested types can become difficult to read;
- the concrete chain is fixed at compile time;
- exposing complex wrapper types in public APIs can be inconvenient.

For many Rust applications, generic decorators are a natural default.

### 7.2 Trait-object decorators

Sometimes the wrapper chain must be assembled dynamically.

For example, an application might read configuration at startup and decide whether logging, caching, or metrics should be enabled.

A trait-object wrapper can support this:

```rust
struct DynamicLoggingSource {
    inner: Box<dyn RecordSource>,
}

impl RecordSource for DynamicLoggingSource {
    fn read(&self, key: &str) -> Result<Option<String>, SourceError> {
        println!("Reading: {key}");

        let result = self.inner.read(key);

        println!("Read completed");

        result
    }
}
```

The `Box<dyn RecordSource>` owns a value whose concrete type is hidden behind the trait object.

A dynamically assembled chain might look like:

```rust
let source: Box<dyn RecordSource> =
    Box::new(DynamicLoggingSource {
        inner: Box::new(CachingSource::new(FileSource)),
    });
```

The caller only sees `dyn RecordSource`.

Trait objects use dynamic dispatch: the concrete implementation is selected at runtime through the trait object's vtable.

They are useful when runtime flexibility matters more than preserving the concrete wrapper type.

### 7.3 Choosing between the two

| Concern | Generic decorator | Trait-object decorator |
|---|---|---|
| Dispatch | Static | Dynamic |
| Concrete type | Known at compile time | Hidden behind trait |
| Runtime composition | More constrained | More flexible |
| Allocation | Not inherently required | `Box` commonly allocates |
| Type complexity | Can become deeply nested | Easier to hide |
| Typical use | Fixed application composition | Runtime-selected implementations |

Neither approach is universally better. Choose according to the system's actual composition requirements.

## 8. Ownership and the wrapped component

A decorator must decide how it relates to the component it wraps.

The examples so far use owned values:

```rust
struct LoggingSource<T> {
    inner: T,
}
```

This means the decorator owns its inner component. Moving the decorator also moves the wrapped value.

Ownership is often the simplest option because the wrapper and the wrapped implementation have the same lifetime.

However, ownership is not the only possibility.

### Borrowing an existing component

A decorator can borrow its inner component:

```rust
struct BorrowedLoggingSource<'a, T> {
    inner: &'a T,
}

impl<T: RecordSource> RecordSource for BorrowedLoggingSource<'_, T> {
    fn read(&self, key: &str) -> Result<Option<String>, SourceError> {
        println!("Reading: {key}");
        self.inner.read(key)
    }
}
```

This is useful when another part of the application owns the source and the decorator only needs temporary access.

The lifetime parameter ensures that the wrapped component remains alive for as long as the decorator can use it.

### Shared ownership

If several components need to share one implementation, reference counting may be appropriate:

- `Rc<T>` for shared ownership within a single thread;
- `Arc<T>` for shared ownership across threads.

Shared ownership does not automatically make mutation safe. If multiple owners need to mutate shared state, an appropriate synchronization or interior-mutability mechanism is still required.

Do not introduce `Rc`, `Arc`, `Mutex`, or `RefCell` merely because a component is decorated. Use them when the ownership and concurrency requirements justify them.

## 9. Preserving errors and domain semantics

A decorator should normally preserve the meaning of the wrapped operation.

Suppose a loader returns:

```rust
trait Loader {
    fn load(&self, path: &str) -> Result<String, SourceError>;
}
```

A logging decorator should not turn a failure into an empty string just to simplify its output.

Likewise, a caching decorator should not treat an error as if the resource did not exist.

The distinction is important:

```text
Ok(Some(value))  -> successful read with data
Ok(None)         -> successful read without data
Err(error)       -> unsuccessful operation
```

A wrapper may intentionally change behavior, but that change must be part of its documented contract.

For example, a retry decorator deliberately performs an operation more than once.

## 10. Retry as a decorator

Retry is useful for operations that can fail temporarily, such as a network request interrupted by a transient connection problem.

However, retrying every error is dangerous. An operation may have reached the remote system even if the client did not receive its response.

Consider a payment operation:

1. The client sends a charge request.
2. The payment provider processes the charge.
3. The response is lost.
4. The client sees a timeout.

Retrying blindly could charge the customer twice.

A retry decorator should therefore distinguish retryable failures from permanent failures and should only be applied when the operation's semantics make retrying safe.

We can make that distinction explicit:

```rust
#[derive(Debug)]
enum LoadError {
    Temporary,
    NotFound,
    InvalidPath,
}

impl LoadError {
    fn is_retryable(&self) -> bool {
        matches!(self, LoadError::Temporary)
    }
}

trait RetryableLoader {
    fn load(&self, path: &str) -> Result<String, LoadError>;
}

struct RetryLoader<L> {
    inner: L,
    max_attempts: u32,
}

impl<L> RetryableLoader for RetryLoader<L>
where
    L: RetryableLoader,
{
    fn load(&self, path: &str) -> Result<String, LoadError> {
        let attempts = self.max_attempts.max(1);

        for attempt in 0..attempts {
            match self.inner.load(path) {
                Ok(value) => return Ok(value),

                Err(error) if error.is_retryable() && attempt + 1 < attempts => {
                    continue;
                }

                Err(error) => return Err(error),
            }
        }

        unreachable!("at least one attempt is always performed")
    }
}
```

The wrapper retries only temporary failures. It immediately returns permanent failures and returns the final temporary failure if all attempts are exhausted.

This example intentionally omits delays and exponential backoff. A production retry policy may need:

- exponential backoff;
- random jitter to avoid synchronized retries;
- an overall deadline;
- cancellation support;
- a maximum retry budget;
- observability for each attempt.

Most importantly, retry safety must be established by the operation's contract. For state-changing operations, idempotency keys or another explicit deduplication mechanism may be necessary.

## 11. Testing decorators independently

A decorator should be testable without requiring the real external resource.

For example, a test can use a fake source that records how many times it was called. The cache test can then verify that:

1. The first request reaches the wrapped source.
2. A repeated request returns the same value.
3. The wrapped source is not called again for a cache hit.
4. Missing records are handled consistently.
5. Errors are not cached as successful results.

The `CountingSource` example earlier demonstrates this approach.

The same technique works for logging, metrics, retry, and other decorators. A fake component can return a controlled sequence of results so that the wrapper's behavior can be tested under both success and failure conditions.

This is particularly valuable because the decorator's responsibility is usually smaller than the responsibility of the underlying system. Tests should focus on that additional behavior rather than duplicating the entire implementation's test suite.

## 12. Decorator versus Proxy

Decorator and Proxy can look almost identical in code.

Both may:

- hold another implementation;
- implement the same interface;
- forward method calls;
- perform work before or after delegation.

The distinction is primarily their intent.

| Decorator | Proxy |
|---|---|
| Adds optional behavior around a component | Controls access to a component |
| Commonly composes multiple responsibilities | Commonly represents or mediates access to another resource |
| Examples: logging, caching, metrics | Examples: authorization, lazy initialization, remote access |
| Focuses on extending behavior | Focuses on access and control |

A caching wrapper may be described as a decorator when it adds optional caching to an existing source. It may also be described as a caching proxy when its purpose is to mediate access to an expensive resource.

The names are not always mutually exclusive. Understand the design intent instead of relying only on the shape of the code.

## 13. Decorator versus Adapter, Bridge, and middleware

These patterns all use composition, but they solve different problems.

### Adapter

An Adapter makes an incompatible interface usable through an expected interface.

For example, a legacy storage system might expose `fetch_record()`, while the application expects `read()`.

The Adapter translates between those interfaces.

A Decorator does not primarily translate an interface. It preserves the component's role while adding behavior.

### Bridge

A Bridge separates an abstraction from an implementation so both can vary independently.

For example, a remote-control abstraction may work with different device implementations.

A Decorator instead wraps an existing component to add a responsibility around its operation.

### Middleware

Middleware is a common architectural technique in request-processing systems.

A middleware component receives a request, performs work, and often passes control to the next component in a pipeline.

Logging, authentication, compression, and request metrics can all be implemented as middleware.

Middleware is not necessarily a separate GoF pattern. It is a broader way of structuring request processing, and its implementation can use decorator-like composition.

A useful distinction is:

- Decorator describes wrapping a component with the same interface.
- Middleware describes a processing pipeline through which requests or responses pass.

A middleware pipeline may use decorators, but the terms are not interchangeable in every architecture.

## 14. When to use Decorator

Decorator is useful when:

- several independent behaviors must be optional;
- the original implementation should remain focused;
- multiple combinations of behavior are needed;
- wrappers can preserve the component's interface;
- behavior can be added through composition rather than modifying the core;
- the wrapper can be tested independently.

Examples include:

- logging around a storage service;
- caching around a data source;
- metrics around a network client;
- compression around a stream;
- tracing around a request handler;
- retry policies around eligible operations.

## 15. When not to use Decorator

Avoid decorators when:

- the added behavior is fundamental to the component's domain identity;
- the wrapper changes the meaning of the interface so substantially that it should be a different abstraction;
- there is only one implementation and no realistic need for optional behavior;
- a simple function or method would be clearer;
- the wrapper chain becomes difficult to inspect and debug;
- the same state is unnecessarily duplicated across wrappers.

A pattern should reduce the cost of change. If it introduces more indirection than the problem warrants, it is not an improvement.

## 16. Common mistakes

### 1. Changing the meaning of the interface

A decorator should preserve the contract expected by callers. Returning fabricated values or silently hiding errors can make the wrapper unsafe to substitute for the original component.

### 2. Caching failures without a policy

A temporary failure should not automatically become a cached permanent result. Decide explicitly whether missing values, errors, or stale values should be cached.

### 3. Retrying non-idempotent operations

A retry can repeat side effects. Never assume that an operation is safe to retry merely because it returns an error.

### 4. Ignoring decorator order

Logging outside a cache may observe cache hits, while logging inside it may not. Composition order can change observable behavior.

### 5. Using interior mutability without a reason

`RefCell`, `Mutex`, and `RwLock` introduce runtime borrowing or synchronization concerns. Choose them because the design needs shared mutation, not because decorators inherently require them.

### 6. Building unnecessarily deep chains

A chain of many wrappers can make debugging and performance analysis difficult. Give the composition a clear structure and make important layers observable.

### 7. Hiding fundamental differences

If two components have different domain contracts, forcing them into one interface merely to decorate them can create confusing abstractions. Use an Adapter or a separate interface when the roles genuinely differ.

## 17. Exercises

1. Implement a `MetricsSource` decorator that counts successful reads, missing records, and failures separately.

2. Implement a caching decorator that uses a `Mutex<HashMap<...>>` instead of `RefCell`. Explain which parts of the design change when the cache becomes thread-safe.

3. Create a decorator that measures the duration of each operation. Decide whether it should record time for successful operations, failed operations, or both.

4. Compose logging, caching, and metrics in two different orders. Explain which operations each logging layer observes.

5. Implement a retry decorator that retries only temporary failures. Add a maximum attempt count and explain why permanent errors should not be retried.

6. Create a fake data source that returns a predetermined sequence of results. Use it to test cache behavior and retry behavior.

7. Compare a generic decorator with a trait-object decorator. Identify a situation where runtime composition is genuinely useful.

8. Explain why a cache may store `Ok(None)` but should not automatically store `Err(...)`.

9. Design a decorator for a stream that compresses outgoing data. Identify which interface the decorator must preserve.

10. Consider an authorization wrapper around a repository. Would you describe it as a Decorator or a Proxy? Explain your reasoning based on its intent.

## Chapter summary

The Decorator pattern adds responsibilities around an existing component while preserving its interface.

A decorator owns or borrows another component, delegates operations to it, and introduces additional behavior. Multiple decorators can be composed into a chain, allowing features such as logging, caching, metrics, tracing, and retry policies to remain independent of the core implementation.

Rust supports this pattern through generic wrappers and trait objects. Generics provide static dispatch and preserve concrete types, while trait objects allow runtime composition behind a shared interface.

The pattern also requires careful reasoning about ownership, interior mutability, error handling, retry safety, and composition order. A decorator should preserve the wrapped component's contract unless a deliberate change is part of its documented responsibility.

The central design lesson is that optional behavior does not always belong inside the core implementation. When responsibilities can be separated cleanly, composition allows them to be added, removed, and combined without multiplying concrete implementations.

## Further reading

- [The Rust Book — Traits](https://doc.rust-lang.org/book/ch10-02-traits.html)
- [The Rust Book — Using Trait Objects That Allow for Values of Different Types](https://doc.rust-lang.org/book/ch18-02-trait-objects.html)
- [The Rust Book — Interior Mutability](https://doc.rust-lang.org/book/ch15-05-interior-mutability.html)
- [Rust Standard Library — `RefCell`](https://doc.rust-lang.org/std/cell/struct.RefCell.html)
- [Rust Standard Library — `Mutex`](https://doc.rust-lang.org/std/sync/struct.Mutex.html)
- *Design Patterns: Elements of Reusable Object-Oriented Software* — Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides.

