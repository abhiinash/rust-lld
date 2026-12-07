# Chapter 8

# Singleton: Shared State or Shared Resource?

## Learning objectives

- distinguish shared state, process-wide state, and a global service;
- recognize hidden dependencies introduced by singleton APIs;
- use `OnceLock`, dependency passing, and process startup composition;
- evaluate thread safety and test isolation;
- decide when singleton is merely global configuration in disguise.

## The logger everyone expects to exist

A small application has a logging subsystem. Modules call `Logger::instance()` or a global `log!` macro because passing a logger through every function appears inconvenient. The logger is process-wide, so a singleton seems natural.

The first problem appears in tests. Tests change log destinations and severity while concurrent test workers observe the same global state. The second problem appears when the application has two logs: an audit log and an operational log. The “only logger” assumption breaks.

A useful Rust distinction is between a **single instance** and a **process-wide dependency**. Rust can make initialization happen once, but it still has to decide whether the component is truly shared.

## Initialization with `OnceLock`

`OnceLock<T>` initializes a value once and provides shared read access:

```rust
use std::sync::OnceLock;

#[derive(Debug)]
struct Metrics {
    prefix: String,
}

impl Metrics {
    fn global() -> &'static Metrics {
        static INSTANCE: OnceLock<Metrics> = OnceLock::new();
        INSTANCE.get_or_init(|| Metrics {
            prefix: "app".to_owned(),
        })
    }

    fn counter(&self, name: &str) {
        println!("{}.{}", self.prefix, name);
    }
}

fn main() {
    Metrics::global().counter("requests");
}
```

The value has a fixed `'static` lifetime. It is shared between threads. `OnceLock` is appropriate for immutable process-wide configuration or lazily initialized read-mostly resources.

Do not use `OnceLock` merely to make construction easier. A hidden static dependency is still hard to replace in tests.

## Mutable global state

If the singleton is mutable, synchronization becomes part of the design:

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
    let mut values = registry().values.lock().unwrap();
    *values.entry(name.to_owned()).or_insert(0) += 1;
}

fn main() {
    increment("requests");
    increment("requests");
    println!("{:?}", registry().values.lock().unwrap());
}
```

The mutex protects invariant and memory safety, but it does not isolate tests or prevent lock coupling. A global counter can become poisoned, contended, and difficult to reset.

## Dependency passing is often simpler

A logger can be an explicit application dependency:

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
    fn execute(&self, job: &str) {
        self.logger.info(&format!("running {job}"));
    }
}

fn main() {
    let worker = Worker { logger: TerminalLogger };
    worker.execute("compact-cache");
}
```

Two applications or tests can now own separate loggers. The architecture remains explicit and there is no process-wide reset protocol.

## When a single shared instance is real

A runtime may genuinely have one shared executor or one database pool. That does not mean every module should discover it through a global symbol. Compose one instance and pass it into components:

```rust
use std::sync::Arc;

trait Counter {
    fn increment(&self);
}

#[derive(Default)]
struct SharedCounter {
    value: std::sync::atomic::AtomicU64,
}

impl Counter for SharedCounter {
    fn increment(&self) {
        self.value.fetch_add(1, std::sync::Ordering::Relaxed);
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
    let requests = RequestService { counter: counter.clone() };
    let reporting = ReportingService { counter };

    requests.counter.increment();
    println!("{}", reporting.counter.value.load(std::sync::Ordering::Relaxed));
}

impl Counter for Arc<SharedCounter> {
    fn increment(&self) {
        (**self).increment();
    }
}
```

The shared counter is visible in the component graph. It can be replaced by a test counter through constructor arguments.

## Singleton and static configuration

Rust's `OnceLock` can represent a configuration loaded once:

```rust
use std::sync::OnceLock;

#[derive(Debug)]
struct Config {
    service_name: String,
}

static CONFIG: OnceLock<Config> = OnceLock::new();

fn config() -> &'static Config {
    CONFIG.get_or_init(|| Config {
        service_name: "rustlld".to_owned(),
    })
}

fn main() {
    println!("{}", config().service_name);
}
```

Configuration should be immutable after startup. If configuration must change, name that operation and synchronize it explicitly. `OnceLock` is not a configuration observer or hot-reload mechanism.

## Common alternatives

- `OnceLock` for immutable, lazily initialized process state.
- `Arc<T>` for a shared resource with explicit lifetime and ownership.
- Constructor injection for testable components.
- Environment variables for process setup, parsed once into a `Config`.
- `Mutex<T>` only for actual shared mutable state.
- Per-request services in multi-tenant applications.

## Trade-offs

A singleton centralizes initialization and avoids repeated allocation. It also centralizes ownership, coupling, test state, and lifecycle. A global resource can conceal that every component is competing for the same mutable service.

If the only reason for a singleton is to avoid function parameters, the architecture likely has a composition problem. Introduce a small application context only when its dependencies are numerous and stable.

## Java comparison

Java commonly implements Singleton with a private constructor and a static `getInstance` method. Rust has no need to enforce private construction for this purpose. `OnceLock` already provides one-time initialization and thread-safe publication. The more important question is whether static visibility is warranted.

## Common mistakes

- Replacing `static mut` with `OnceLock<Mutex<T>>` without designing reset semantics.
- Using a singleton for every service used in only one call graph.
- Returning mutable references to global state.
- Assuming initialization order is guaranteed.
- Combining operational and audit logs because a global logger is convenient.
- Treating test isolation as a logging-only problem.

## Exercises

1. Convert a global logger into constructor-injected dependencies.
2. Implement `OnceLock<Config>` and test two configuration parse failures.
3. Compare `Mutex<HashMap>` and explicit service state for request counting.
4. Find a singleton in a project and draw which components depend on it.
5. Explain whether `OnceLock` should own mutable state in a multi-tenant server.

## Chapter summary

Singleton is a name for a deliberate lifetime and sharing arrangement. Rust may implement it with `OnceLock`, static synchronization primitives, or shared ownership. The design question is not how to ensure one instance, but whether global discovery and shared mutable state are appropriate. Prefer explicit composition unless process-wide state is a genuine property of the system.

## Further reading

- The Gang of Four description of Singleton.
- Rust standard library documentation for `OnceLock` and synchronization primitives.
- Dependency injection and composition roots in later chapters.
