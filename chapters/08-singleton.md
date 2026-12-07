# Chapter 8

# Singleton: Shared State or Shared Resource?

## Introduction

Imagine an application with a logging subsystem.

Every module needs to write messages, so the developer creates a global logger. Any part of the program can access it through a function such as `Logger::instance()` or a global logging macro.

At first, this looks convenient. There is one logger, initialization happens once, and nobody needs to pass a logger through every function.

Then the application grows.

Tests need different logging configurations. A background worker needs a separate log destination. The application introduces an audit log that must remain separate from operational logs. Multiple threads begin writing concurrently.

The original assumption — that the entire process needs exactly one logger — is no longer obviously correct.

This is the central problem behind the Singleton pattern.

The Singleton pattern attempts to ensure that a type has only one instance and provides a global point of access to that instance. It is one of the most recognizable creational patterns, but also one of the most frequently overused.

Rust provides mechanisms such as `OnceLock`, `LazyLock`, static items, and synchronization primitives that can implement parts of the Singleton design. However, having those mechanisms available does not mean that every shared service should become a global.

The important distinction is between:

- **Single instance:** only one instance is created within a particular scope.
- **Shared instance:** multiple components use the same instance.
- **Global access:** components can discover an instance through a process-wide name or function.
- **Shared mutable state:** multiple parts of the program can modify common data.

These are separate design decisions. A system may need one of them without needing the others.

## Learning objectives

By the end of this chapter, you should be able to:

- explain the traditional Singleton pattern;
- distinguish a single instance from global access and shared mutable state;
- use `OnceLock` for one-time initialization;
- understand the role of `LazyLock`;
- recognize when synchronization is required;
- explain why a global mutable object creates testing and concurrency concerns;
- use `Arc<T>` to share ownership explicitly;
- replace unnecessary singletons with constructor injection;
- identify when process-wide state is a genuine architectural requirement.

## 1. Understanding the Singleton pattern

The traditional Singleton pattern has two defining characteristics:

1. A type controls the creation of its instance so that only one instance is available.
2. It provides a globally accessible way to retrieve that instance.

In a conventional object-oriented implementation, this often involves:

- a private constructor;
- a private static instance;
- a public static method that returns the instance.

The following is a conceptual Java-style example:

```java
public final class Logger {
    private static final Logger INSTANCE = new Logger();

    private Logger() {}

    public static Logger getInstance() {
        return INSTANCE;
    }
}
```

The constructor prevents external code from creating another instance through the normal public API. The static method provides access to the shared object.

This approach combines instance control with global discovery.

The two characteristics are often treated as one, but they do not have to be.

For example, an application can construct a database pool once and pass shared ownership of it to several services. There is one pool, but no global lookup function.

That arrangement provides a single shared instance without necessarily implementing the traditional Singleton pattern.

### 1.1 Why does Singleton exist?

There are situations in which a resource is naturally shared.

Examples include:

- process-wide metrics;
- immutable application configuration;
- a shared database connection pool;
- a runtime-wide task executor;
- a centralized cache;
- a process-wide logging backend.

Creating multiple independent instances may be wasteful or incorrect in some of these cases.

For example, a connection pool manages a bounded collection of database connections. Creating a separate pool for every service may waste resources and multiply connection limits.

A shared pool can be a sensible architectural decision.

However, that does not automatically justify a global `DatabasePool::instance()` function. The application can create one pool during startup and distribute it to the components that need it.

The resource may need one instance. Its consumers do not necessarily need global access.

## 2. The logger everyone expects to exist

Consider a small application with a global logger.

```rust
struct Logger;

impl Logger {
    fn instance() -> &'static Logger {
        // Global instance would be returned here.
        todo!()
    }

    fn info(&self, message: &str) {
        println!("[info] {message}");
    }
}
```

Every component can now call:

```rust
fn process_request() {
    Logger::instance().info("request received");
}
```

The function does not reveal that logging is one of its dependencies.

This is the first architectural cost of a global singleton: **it hides dependencies**.

A function such as:

```rust
fn process_request() {
    // ...
}
```

appears to have no arguments and therefore no explicit dependencies. In reality, it depends on the globally accessible logger.

The dependency exists, but the function signature does not communicate it.

This creates several problems.

### 2.1 Hidden dependencies

A developer reading the function signature cannot determine everything the function requires.

The dependency is discovered by examining the implementation and tracing its global accesses.

This makes the system harder to understand as it grows.

### 2.2 Difficult testing

Suppose a test needs to capture log messages instead of printing them.

With an injected logger, the test can provide a recording implementation.

With a global logger, the test may need to modify process-wide state, replace a global instance, or introduce a reset mechanism.

Those operations can become difficult when tests run concurrently.

### 2.3 Shared configuration

One test might change the log level to `Debug`, while another expects the logger to remain at `Error`.

If both tests access the same mutable global configuration, they can interfere with one another.

The problem is not merely that the logger is global. The problem is that the tests share mutable state without isolation.

### 2.4 Incorrect assumptions about uniqueness

The original application might have needed one operational logger.

Later, it introduces:

- an audit logger;
- a security-event logger;
- a test logger;
- a logger for a separate subsystem.

The assumption that one global logger is sufficient becomes a limitation.

The design has turned an implementation decision into a system-wide restriction.

## 3. One-time initialization with `OnceLock`

Rust's standard library provides `OnceLock<T>` for a value that is initialized at most once.

It is particularly useful when initialization is lazy: the value is not created until it is first requested.

```rust
use std::sync::OnceLock;

#[derive(Debug)]
struct Metrics {
    prefix: String,
}

impl Metrics {
    fn counter(&self, name: &str) {
        println!("{}.{}", self.prefix, name);
    }
}

fn metrics() -> &'static Metrics {
    static INSTANCE: OnceLock<Metrics> = OnceLock::new();

    INSTANCE.get_or_init(|| Metrics {
        prefix: "app".to_owned(),
    })
}

fn main() {
    metrics().counter("requests");
    metrics().counter("errors");
}
```

Let's examine the important parts.

### 3.1 The static declaration

```rust
static INSTANCE: OnceLock<Metrics> = OnceLock::new();
```

The `static` item has a process-wide lifetime.

There is one `OnceLock` associated with this static item. Its value begins uninitialized.

### 3.2 Lazy initialization

```rust
INSTANCE.get_or_init(|| Metrics {
    prefix: "app".to_owned(),
})
```

The supplied closure initializes the value if it has not already been initialized.

If another caller has already initialized it, the existing value is returned.

The returned reference has a `'static` lifetime because the initialized value is stored inside a static item.

### 3.3 Thread safety

`OnceLock` supports safe one-time initialization across threads.

Multiple threads can attempt to initialize the same cell. The initialization mechanism ensures that the value is published safely and that callers receive the initialized value.

The type of value stored in the cell still matters.

A shared reference to a value can be safely used across threads only when the relevant thread-safety requirements are satisfied. In particular, a `static` `OnceLock<T>` must satisfy the requirements for static sharing, which generally means its stored type must be `Sync`.

The synchronization used to initialize a value does not magically make every possible `T` safe to share across threads.

### 3.4 When is `OnceLock` appropriate?

It is useful for:

- immutable process-wide configuration;
- lazily initialized lookup tables;
- expensive read-mostly resources;
- static registries that are initialized once;
- process-wide metadata.

It is not automatically the right choice for every service.

`OnceLock` solves one-time initialization. It does not solve dependency management, test isolation, resource replacement, or application architecture.

### 3.5 Initialization failure and retry

The initializer passed to `get_or_init` must produce a value of type `T`.

If the initializer panics, the cell remains uninitialized and a later call can attempt initialization again.

If initialization can fail through an ordinary error, consider `get_or_try_init` where supported by the Rust version you target, or store a `Result` inside the cell:

```rust
use std::sync::OnceLock;

struct Config {
    service_name: String,
}

static CONFIG: OnceLock<Result<Config, String>> = OnceLock::new();

fn config() -> Result<&'static Config, &'static String> {
    match CONFIG.get_or_init(|| {
        Ok(Config {
            service_name: "rustlld".to_owned(),
        })
    }) {
        Ok(config) => Ok(config),
        Err(error) => Err(error),
    }
}
```

This example caches the result, including a failure. Once the initializer returns `Err`, later calls receive that same stored error rather than retrying the operation.

That may be desirable for configuration that should be loaded once and treated as fixed for the lifetime of the process.

If retrying is required, the initialization and retry policy must be designed explicitly.

## 4. `LazyLock`: initialization as a static value

Rust also provides `LazyLock<T>`.

It is useful when a static value can be initialized lazily using a predetermined initializer.

```rust
use std::sync::LazyLock;

struct Config {
    service_name: String,
}

static CONFIG: LazyLock<Config> = LazyLock::new(|| Config {
    service_name: "rustlld".to_owned(),
});

fn main() {
    println!("{}", CONFIG.service_name);
}
```

The distinction is small but useful.

- `OnceLock` allows a value to be initialized later, often through an explicit initialization call.
- `LazyLock` stores an initializer and evaluates it when the value is first accessed.

Use `OnceLock` when the initialization value or timing needs to be controlled by the application.

Use `LazyLock` when the initializer is naturally associated with the static declaration.

Both provide lazy, one-time initialization. Neither automatically makes global state a good architectural choice.

## 5. Mutable global state

A global value that is only read after initialization is relatively straightforward.

Mutable global state is more complicated.

Consider a process-wide registry that stores request counts.

```rust
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};

struct Registry {
    values: Mutex<HashMap<String, u64>>,
}

fn registry() -> &'static Registry {
    static INSTANCE: OnceLock<Registry> = OnceLock::new();

    INSTANCE.get_or_init(|| Registry {
        values: Mutex::new(HashMap::new()),
    })
}

fn increment(name: &str) {
    let mut values = registry()
        .values
        .lock()
        .expect("registry mutex was poisoned");

    *values.entry(name.to_owned()).or_insert(0) += 1;
}

fn main() {
    increment("requests");
    increment("requests");
    increment("errors");

    let values = registry()
        .values
        .lock()
        .expect("registry mutex was poisoned");

    println!("{values:?}");
}
```

This design combines two mechanisms:

- `OnceLock` ensures the registry is initialized once.
- `Mutex` protects mutable access to the registry.

They solve different problems.

### 5.1 What does the mutex protect?

A `Mutex<T>` provides mutually exclusive access to the protected value.

Only one thread can hold its lock at a time.

This is important because a `HashMap` is not designed for unsynchronized concurrent mutation.

Without synchronization, multiple threads could attempt to modify the map simultaneously, causing a data race and violating Rust's memory-safety guarantees.

The mutex ensures that modifications happen through controlled access.

### 5.2 Synchronization does not mean good architecture

The registry is now safe from unsynchronized concurrent mutation, but several design concerns remain.

**Lock contention**

If many threads frequently access the registry, they may spend time waiting for the same mutex.

**Lock coupling**

A component that holds the lock for too long can delay unrelated operations.

**Poisoning**

If a thread panics while holding a mutex, subsequent lock attempts may return a poisoning error.

**Test interference**

Every test that uses the registry accesses the same process-wide map.

**Lifecycle**

The registry is initialized once, but there is no obvious way to replace it with a fresh instance for an independent application run.

Synchronization solves memory-safety problems. It does not automatically solve lifecycle, testing, or coupling problems.

### 5.3 Avoid unnecessary global reset mechanisms

A common response to test interference is to add a global reset function.

For example:

```rust
fn reset_registry() {
    registry()
        .values
        .lock()
        .expect("registry mutex was poisoned")
        .clear();
}
```

This clears the data, but it does not make the registry independent between tests.

Two tests can still interfere:

1. Test A resets the registry.
2. Test A inserts a value.
3. Test B resets the registry.
4. Test A checks its expected value and fails.

A reset function does not provide isolation when concurrent tests share the same mutable resource.

A better design is often to create a separate registry for each test.

```rust
use std::collections::HashMap;
use std::sync::Mutex;

#[derive(Default)]
struct Registry {
    values: Mutex<HashMap<String, u64>>,
}

impl Registry {
    fn increment(&self, name: &str) {
        let mut values = self.values.lock().unwrap();

        *values.entry(name.to_owned()).or_insert(0) += 1;
    }

    fn get(&self, name: &str) -> u64 {
        let values = self.values.lock().unwrap();

        values.get(name).copied().unwrap_or(0)
    }
}

#[test]
fn counts_requests_independently() {
    let registry = Registry::default();

    registry.increment("requests");
    registry.increment("requests");

    assert_eq!(registry.get("requests"), 2);
}

#[test]
fn a_new_registry_starts_empty() {
    let registry = Registry::default();

    assert_eq!(registry.get("requests"), 0);
}
```

Each test owns its own registry.

There is no shared process-wide state to reset, and the tests can run independently.

## 6. Dependency passing is often simpler

A logger does not need to be global merely because many components use it.

It can be represented as an explicit dependency.

```rust
trait Logger: Send + Sync {
    fn info(&self, message: &str);
}

struct TerminalLogger;

impl Logger for TerminalLogger {
    fn info(&self, message: &str) {
        println!("[info] {message}");
    }
}

struct Worker<L> {
    logger: L,
}

impl<L: Logger> Worker<L> {
    fn new(logger: L) -> Self {
        Self { logger }
    }

    fn execute(&self, job: &str) {
        self.logger.info(&format!("running {job}"));
    }
}

fn main() {
    let worker = Worker::new(TerminalLogger);

    worker.execute("compact-cache");
}
```

The logger is now visible in the worker's structure.

The worker cannot be constructed without providing an implementation of `Logger`.

This has several advantages:

- dependencies are explicit;
- tests can provide a different implementation;
- different workers can use different loggers;
- the service does not need global access;
- ownership and lifetime are determined through ordinary Rust types.

This is closely related to the dependency-injection discussion in Chapter 6.

### 6.1 A recording logger for tests

A test implementation can capture messages instead of printing them.

```rust
use std::sync::Mutex;

#[derive(Default)]
struct RecordingLogger {
    messages: Mutex<Vec<String>>,
}

impl Logger for RecordingLogger {
    fn info(&self, message: &str) {
        self.messages
            .lock()
            .unwrap()
            .push(message.to_owned());
    }
}

#[test]
fn worker_uses_the_supplied_logger() {
    let logger = RecordingLogger::default();

    let worker = Worker::new(&logger);

    worker.execute("compact-cache");

    let messages = logger.messages.lock().unwrap();

    assert_eq!(messages.len(), 1);
    assert_eq!(messages[0], "running compact-cache");
}
```

For this test, the `Worker` type needs to accept a borrowed logger. One possible definition is:

```rust
struct Worker<'a, L> {
    logger: &'a L,
}

impl<'a, L: Logger> Worker<'a, L> {
    fn new(logger: &'a L) -> Self {
        Self { logger }
    }

    fn execute(&self, job: &str) {
        self.logger.info(&format!("running {job}"));
    }
}
```

The worker borrows the logger instead of owning it.

This is a useful example of how dependency injection and ownership work together: the dependency is explicit, and the lifetime relationship is represented in the type.

For a production logger, the implementation may own file handles, buffers, or other resources. The ownership decision should follow the actual lifecycle requirements.

## 7. One shared instance without global access

Sometimes multiple services genuinely need the same resource.

A database connection pool is a common example.

Suppose an application has a request service and a reporting service. Both need access to the same counter or resource.

Rust's `Arc<T>` provides shared ownership across threads.

```rust
use std::sync::{
    Arc,
    atomic::{AtomicU64, Ordering},
};

#[derive(Default)]
struct SharedCounter {
    value: AtomicU64,
}

impl SharedCounter {
    fn increment(&self) {
        self.value.fetch_add(1, Ordering::Relaxed);
    }

    fn get(&self) -> u64 {
        self.value.load(Ordering::Relaxed)
    }
}

struct RequestService {
    counter: Arc<SharedCounter>,
}

struct ReportingService {
    counter: Arc<SharedCounter>,
}

fn main() {
    let counter = Arc::new(SharedCounter::default());

    let requests = RequestService {
        counter: Arc::clone(&counter),
    };

    let reporting = ReportingService {
        counter: Arc::clone(&counter),
    };

    requests.counter.increment();
    requests.counter.increment();

    println!("{}", reporting.counter.get());
}
```

Both services hold an `Arc` pointing to the same `SharedCounter`.

The counter is created once, but its access is distributed explicitly.

### 7.1 Why use `Arc`?

`Arc<T>` stands for atomically reference-counted ownership.

It allows multiple owners to hold references to the same allocation.

When one owner is dropped, the other owners remain valid. The allocation is destroyed when the final strong reference is dropped.

`Arc` is useful when:

- multiple components need to own a shared resource;
- the resource must outlive an individual caller;
- the components may run on different threads;
- borrowing alone does not express the required ownership relationship.

`Arc` does not automatically make the inner value mutable or thread-safe.

The inner type must support the intended access pattern.

For example:

- `Arc<Config>` can share immutable configuration when `Config` is `Sync`.
- `Arc<Mutex<Registry>>` can share mutable state protected by a mutex.
- `Arc<AtomicU64>` can share an atomic counter.

### 7.2 Why is `Ordering::Relaxed` used?

The counter uses:

```rust
self.value.fetch_add(1, Ordering::Relaxed);
```

An atomic operation guarantees that the counter update itself is atomic.

`Relaxed` ordering is sufficient when the counter is used only as a numeric counter and does not synchronize access to other data.

It does not establish ordering relationships between unrelated memory operations.

If the counter were being used as a signal that other data was ready, a stronger synchronization design might be necessary.

Memory ordering is not a decorative performance setting. It is part of the correctness argument for concurrent code.

### 7.3 Is this a Singleton?

The counter has one allocation in this particular application run, and multiple services share it.

However, it is not globally discoverable through a static accessor.

The application controls its creation and distribution.

This is often a better design because the shared resource is visible in the component graph.

It is also easier to replace during testing.

## 8. Singleton and static configuration

Configuration is one of the strongest candidates for process-wide initialization.

An application may read environment variables, configuration files, or command-line arguments during startup.

Once parsed, the configuration may remain immutable for the lifetime of the process.

```rust
use std::sync::OnceLock;

#[derive(Debug)]
struct Config {
    service_name: String,
    max_connections: usize,
}

static CONFIG: OnceLock<Config> = OnceLock::new();

fn config() -> &'static Config {
    CONFIG.get_or_init(|| Config {
        service_name: "rustlld".to_owned(),
        max_connections: 32,
    })
}

fn main() {
    println!("{}", config().service_name);
    println!("{}", config().max_connections);
}
```

This is a reasonable use of process-wide immutable state when the application truly has one configuration for its entire process.

However, there are two important design considerations.

### 8.1 Parse configuration at the application boundary

In a real application, configuration usually comes from external inputs.

It is better to parse and validate those inputs at startup rather than letting every component read environment variables independently.

A typical flow is:

1. Read environment variables or configuration files.
2. Parse values into typed fields.
3. Validate constraints.
4. Construct a `Config`.
5. Pass the configuration to the services that need it.

This keeps external input handling separate from business logic.

It also makes invalid configuration fail early, before the application begins serving requests.

### 8.2 Configuration may not always be global

A multi-tenant application may serve several customers with different settings.

A single process-wide configuration object would be inappropriate if the settings vary by tenant.

Similarly, a test suite may need multiple configurations in the same process.

In those situations, configuration should be passed explicitly to the relevant application or request context.

### 8.3 `OnceLock` is not a hot-reload mechanism

Once a `OnceLock` is initialized, it cannot be replaced with a different value through ordinary `set` or `get_or_init` usage.

If configuration must change at runtime, that requirement needs an explicit design.

Possible approaches include:

- an `RwLock<Config>` for synchronized replacement and reading;
- immutable configuration snapshots shared through `Arc<Config>`;
- a configuration service that publishes updated versions;
- per-request configuration snapshots.

The correct approach depends on how updates should become visible and whether readers may continue using an older configuration.

Do not use a one-time initialization primitive to represent a resource that is expected to change.

## 9. The application composition root

Chapter 6 introduced the composition root: the part of an application responsible for assembling concrete implementations and connecting dependencies.

This is especially important when a resource must be shared.

Consider an application with:

- a logger;
- a database pool;
- a metrics registry;
- a request service;
- a reporting service.

A global Singleton approach might let each service discover its dependencies independently.

An explicit composition root constructs the resources and distributes them.

Conceptually:

```rust
struct Application {
    requests: RequestService,
    reporting: ReportingService,
}

fn build_application() -> Application {
    let counter = Arc::new(SharedCounter::default());

    let requests = RequestService {
        counter: Arc::clone(&counter),
    };

    let reporting = ReportingService {
        counter,
    };

    Application {
        requests,
        reporting,
    }
}
```

The application has one shared counter, but the relationship is visible.

This arrangement offers several benefits:

- initialization happens in one known place;
- dependencies can be replaced;
- tests can construct separate application instances;
- resource lifetimes are easier to understand;
- the application does not depend on hidden global discovery.

The composition root does not need to be a large framework or a complex dependency-injection container.

It can simply be the startup function that constructs the application's components.

### 9.1 Application context

When an application has many dependencies, passing them individually through several construction layers can become cumbersome.

A small application context may help:

```rust
use std::sync::Arc;

struct AppContext {
    counter: Arc<SharedCounter>,
}
```

Services can receive the context or the particular dependencies they require.

However, a context object can become a service locator in disguise if every component receives access to everything.

Prefer narrow dependencies when practical.

A request service that only needs a counter should not automatically gain access to the database pool, filesystem, email sender, and every other application service.

The goal is to make dependencies manageable without hiding them.

## 10. Choosing between `OnceLock`, `Arc`, and dependency injection

These mechanisms solve different problems.

| Mechanism | Primary responsibility | Typical use |
|---|---|---|
| `OnceLock<T>` | Initialize a value at most once | Lazy process-wide initialization |
| `LazyLock<T>` | Lazily evaluate a predefined initializer | Static immutable configuration |
| `Arc<T>` | Share ownership of one allocation | Shared resources across components or threads |
| `Mutex<T>` | Protect exclusive mutable access | Shared mutable state |
| `RwLock<T>` | Allow concurrent readers and exclusive writers | Read-heavy shared state |
| Constructor injection | Make dependencies explicit | Testable application components |
| Plain owned value | Give one component responsibility for a value | Local or independently owned state |

These mechanisms can be combined.

For example:

- `OnceLock<Config>` can hold immutable process-wide configuration.
- `Arc<Mutex<Registry>>` can share mutable state across threads.
- Constructor injection can distribute an `Arc<DatabasePool>` to several services.

The important thing is to select each mechanism for the responsibility it actually provides.

Do not introduce `Arc<Mutex<T>>` simply because a value is used in multiple places. First determine whether those places need shared ownership, shared mutation, or merely access through borrowing.

## 11. When Singleton is justified

The Singleton pattern is not inherently wrong.

There are situations where process-wide access is a deliberate and reasonable requirement.

Examples may include:

### 11.1 Immutable process metadata

A process-wide build version, application identifier, or fixed configuration value may naturally be initialized once and read everywhere.

### 11.2 Global instrumentation

Some instrumentation systems intentionally maintain process-wide counters or registries.

Even here, the design should consider how tests, multiple application instances, and concurrent updates are handled.

### 11.3 Runtime infrastructure

A runtime may maintain one scheduler, executor, or other shared infrastructure resource.

That resource may be created once and shared across many components.

### 11.4 Static lookup data

A large lookup table that is expensive to construct and never changes may be initialized lazily and shared.

### 11.5 Explicitly process-scoped resources

Some resources are defined by the process boundary itself. In those cases, process-wide lifetime can be a legitimate part of the design.

The key is to establish that the resource genuinely belongs to the process rather than merely being convenient to access globally.

## 12. When Singleton is a poor choice

Singleton is usually a poor fit when:

- the application needs multiple independent instances;
- tests need isolated state;
- different tenants require different configurations;
- the resource must be replaced during execution;
- consumers should be able to choose different implementations;
- the global accessor hides important dependencies;
- the only motivation is avoiding constructor arguments.

A particularly common mistake is turning every service into a singleton because the application currently constructs only one of it.

A service being instantiated once today does not prove that it should be globally accessible forever.

An application may have one `UserService` simply because it currently has one application instance. That does not make `UserService` a process-wide resource.

The lifetime of an object should follow its responsibility and the application's architecture, not an arbitrary rule that every service must be unique.

## 13. Java comparison

In Java, Singleton is commonly implemented through a private constructor and a static `getInstance()` method.

Rust has no direct need for that exact structure.

`OnceLock` can provide one-time initialization, and static items can provide process-wide storage.

But the more important difference is how Rust makes ownership and sharing explicit.

In Java, references to a singleton are commonly available through a static method. In Rust, a shared resource can be represented through:

- a `'static` reference to a static value;
- an `Arc<T>` shared among owners;
- a borrowed reference with a constrained lifetime;
- an injected generic dependency;
- a trait object behind an explicit shared pointer.

Rust gives the developer several ways to express the relationship.

The fact that `OnceLock` can implement a global singleton does not make it the default choice.

The design should begin with the resource's ownership and lifetime requirements.

## 14. Common mistakes

### Mistake 1: Treating one instance and global access as the same thing

An application may need one shared database pool without needing a global accessor.

**Better approach:** Construct the resource once and distribute shared ownership through the composition root.

### Mistake 2: Using `OnceLock` to avoid constructor arguments

A global dependency may make construction appear easier, but it hides the dependency from the component's interface.

**Better approach:** Use constructor injection when the dependency belongs to a particular service.

### Mistake 3: Assuming `OnceLock` makes all stored values thread-safe

One-time initialization does not make an arbitrary mutable value safe for concurrent access.

**Better approach:** Check the stored type's `Send` and `Sync` requirements and use appropriate synchronization for shared mutation.

### Mistake 4: Replacing `static mut` with `OnceLock<Mutex<T>>` without reconsidering the architecture

This may improve memory safety while preserving hidden dependencies and global test interference.

**Better approach:** First determine whether the state should be global at all.

### Mistake 5: Using a global reset function to solve test isolation

A reset function cannot guarantee isolation when multiple tests access the same mutable global concurrently.

**Better approach:** Construct independent state for each test.

### Mistake 6: Assuming a global logger is always sufficient

Operational logs, audit logs, and security logs may have different requirements.

**Better approach:** Model distinct logging responsibilities explicitly.

### Mistake 7: Using `Arc` when borrowing is enough

Shared ownership has a runtime reference-counting cost and changes the ownership relationship.

**Better approach:** Use borrowing when a component only needs temporary access and another component clearly owns the resource.

### Mistake 8: Using a mutex for every shared value

A mutex introduces locking, contention, and poisoning considerations.

**Better approach:** Consider whether the value can be immutable, atomically updated, or owned independently.

### Mistake 9: Assuming global configuration is suitable for multi-tenant systems

Different users or tenants may need different settings within the same process.

**Better approach:** Pass tenant-specific configuration through an explicit request or application context.

### Mistake 10: Assuming a singleton must live forever

A process-wide static value has a different lifecycle from an application-owned resource.

**Better approach:** Choose a lifetime that matches the resource's actual responsibility.

## 15. Exercises

### Exercise 1: Identify the actual requirement

A web application has one database connection pool.

The developer proposes implementing it as a global Singleton.

Answer the following:

1. Does the application require exactly one pool?
2. Does every module need global access to it?
3. Could the application create the pool at startup and distribute `Arc<Pool>`?
4. How would tests construct independent pools?
5. What changes if the application supports multiple database clusters?

Explain the difference between one shared resource and one globally accessible resource.

### Exercise 2: Replace a global logger

A program has a global logger that writes to standard output.

Refactor the design so that:

- a worker receives its logger through construction;
- a test can supply a recording logger;
- two workers can use different logger implementations;
- no global reset function is necessary.

Explain how the new design changes dependency visibility.

### Exercise 3: Choose an initialization primitive

For each requirement, select an appropriate mechanism and justify your decision.

1. An immutable application identifier that is initialized lazily.
2. A configuration object parsed at startup and never changed.
3. A registry shared across threads and modified frequently.
4. A database pool shared by several application services.
5. A configuration object that must be replaced during runtime.
6. A lookup table that is expensive to construct but never modified.

Consider `OnceLock`, `LazyLock`, `Arc`, `Mutex`, `RwLock`, and ordinary dependency injection.

### Exercise 4: Global mutable state

A process-wide `HashMap<String, u64>` stores request counts.

The map is protected by `OnceLock<Mutex<HashMap<String, u64>>>`.

Answer:

1. What does `OnceLock` guarantee?
2. What does `Mutex` guarantee?
3. Can two threads mutate the map simultaneously?
4. Can two tests interfere with one another?
5. What would an independently owned registry look like?

### Exercise 5: Analyze a Singleton

Find a Singleton implementation in a codebase you have access to.

Identify:

- how its instance is created;
- how callers access it;
- what lifetime it has;
- whether it contains mutable state;
- whether it is thread-safe;
- how tests replace or isolate it;
- whether multiple instances might become necessary.

Decide whether the design should remain global or be replaced by explicit dependency passing.

### Exercise 6: Multi-tenant configuration

A server supports multiple organizations.

Each organization has its own API credentials, rate limits, and feature settings.

A developer proposes storing the configuration in a global `OnceLock<Config>`.

Explain why this may be an incorrect model.

Suggest a design that separates process-wide configuration from organization-specific configuration.

### Exercise 7: Shared ownership or borrowing?

A reporting service needs access to a metrics registry.

Compare these alternatives:

- `&Registry`;
- `Arc<Registry>`;
- `Arc<Mutex<Registry>>`.

For each one, explain the ownership and mutation relationship it represents.

Which would you choose if the registry is immutable? What changes if multiple threads need to update it?

## 16. Chapter summary

The Singleton pattern attempts to control instance creation and provide global access to a shared instance.

Rust provides several mechanisms that can implement different aspects of this arrangement.

- `OnceLock<T>` provides one-time initialization.
- `LazyLock<T>` provides lazy initialization from a predefined initializer.
- `Arc<T>` provides shared ownership.
- `Mutex<T>` and `RwLock<T>` provide synchronized access to mutable state.
- Constructor injection makes dependencies explicit and improves test isolation.

These mechanisms solve different problems and should not be treated as interchangeable.

The most important distinction is between a resource that needs to be shared and a resource that needs to be globally accessible.

A database pool, metrics registry, or application configuration may genuinely be shared. That does not mean every component should discover it through a global function.

Prefer explicit construction and dependency passing unless process-wide access is a real requirement.

**A resource may need one instance. Its consumers do not necessarily need a global variable.**

## Further reading

1. *Design Patterns: Elements of Reusable Object-Oriented Software* — Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides. The original description of the Singleton pattern.
2. [Rust standard library: `OnceLock`](https://doc.rust-lang.org/std/sync/struct.OnceLock.html) — one-time initialization of shared values.
3. [Rust standard library: `LazyLock`](https://doc.rust-lang.org/std/sync/struct.LazyLock.html) — lazy initialization using a stored initializer.
4. [Rust standard library: `Arc`](https://doc.rust-lang.org/std/sync/struct.Arc.html) — atomically reference-counted shared ownership.
5. [Rust standard library: `Mutex`](https://doc.rust-lang.org/std/sync/struct.Mutex.html) — mutual exclusion for shared state.
6. [The Rustonomicon](https://doc.rust-lang.org/nomicon/) — deeper discussion of Rust's memory model, concurrency, and safety guarantees.
7. [The Rust Programming Language](https://doc.rust-lang.org/book/) — ownership, concurrency, and shared-state programming.

## Looking ahead

Singleton concerns the creation and lifetime of a shared instance. The next creational pattern addresses a different problem: deciding which concrete object to create without coupling the code that uses it to the creation process.

That leads to the **Factory Method pattern**.

