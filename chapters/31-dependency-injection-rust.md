# Chapter 31

# Dependency Injection in Rust

## Learning objectives
- construct explicit component graphs;
- choose generics, closures, or trait objects;
- distinguish application construction from runtime policy;
- test components with fakes;
- locate the composition root.

## The service that creates its own database

A `BillingService` constructs a database client. Tests cannot replace it, and service startup is hidden inside business methods.

```rust
trait InvoiceStore { fn save(&mut self, id: u64) -> Result<(), &'static str>; }

struct MemoryStore(std::collections::HashMap<u64, ()>);
impl InvoiceStore for MemoryStore {
    fn save(&mut self, id: u64) -> Result<(), &'static str> { self.0.insert(id, ()); Ok(()) }
}

struct BillingService<S> { store: S }
impl<S: InvoiceStore> BillingService<S> {
    fn finalize(&mut self, id: u64) -> Result<(), &'static str> { if id == 0 { Err("invalid invoice") } else { self.store.save(id) } }
}

fn main() {
    let mut billing = BillingService { store: MemoryStore(std::collections::HashMap::new()) };
    billing.finalize(42).unwrap();
}
```

The service owns policy. The store is passed in and can be replaced.

## Constructor injection

Constructor injection makes dependencies visible and keeps a component usable without a global registry:

```rust
struct RequestContext<S, C> { store: S, clock: C }
trait Clock { fn millis(&self) -> u128; }

struct SystemClock;
impl Clock for SystemClock { fn millis(&self) -> u128 { 0 } }
```

If a dependency is optional, model it as `Option` or an in-memory implementation instead of hiding lookup in a method.

## Dynamic dependencies

Runtime-selected plugins use trait objects:

```rust
struct NotificationService { sender: Box<dyn Fn(&str) -> Result<(), &'static str>> }

impl NotificationService {
    fn notify(&self, address: &str) -> Result<(), &'static str> { (self.sender)(address) }
}
```

Most small graphs should use generics. Trait objects are useful at plugin, network, or library boundaries.

## Composition root

The root builds concrete implementations once and passes them inward:

```rust
fn main() {
    let store = MemoryStore(std::collections::HashMap::new());
    let mut billing = BillingService { store };
    let _ = billing.finalize(1);
}
```

A separate `main` or `bootstrap` module prevents production constructors from spreading through domain code.

## Exercises
1. Inject a clock and test expired sessions.
2. Compare a generic service and `dyn InvoiceStore`.
3. Replace a global repository with constructor injection.
4. Build a small composition root.
5. Explain when an injected closure is preferable.

## Chapter summary

Dependency injection in Rust is explicit constructor or argument ownership. Generics provide compile-time composition; trait objects support runtime composition. The composition root assembles concrete implementations while policies remain testable.
