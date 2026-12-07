# Chapter 6

# Interfaces, Dependency Inversion, and Dependency Injection

## Learning objectives

- distinguish an interface from an implementation and from a data format;
- apply dependency inversion in Rust;
- use traits for capabilities rather than object-oriented labels;
- construct dependencies explicitly;
- avoid trait objects when compile-time generics express the design more clearly.

## The notifier that does not need a network

A user-registration workflow sends a welcome notification. The first implementation directly calls an HTTP client:

```rust
fn register_user(email: &str) {
    println!("created {email}");
    println!("POST /welcome {email}");
}
```

Tests would need to verify HTTP calls or inspect logs. The useful abstraction is the notification capability:

```rust
trait WelcomeNotifier {
    fn welcome(&self, email: &str) -> Result<(), &'static str>;
}

struct RecordingNotifier;

impl WelcomeNotifier for RecordingNotifier {
    fn welcome(&self, email: &str) -> Result<(), &'static str> {
        println!("welcome queued for {email}");
        Ok(())
    }
}

struct RegistrationService<N> {
    notifier: N,
}

impl<N: WelcomeNotifier> RegistrationService<N> {
    fn register(&self, email: &str) -> Result<(), &'static str> {
        if email.is_empty() { return Err("email is required"); }
        self.notifier.welcome(email)
    }
}

fn main() {
    let service = RegistrationService { notifier: RecordingNotifier };
    service.register("ada@example.com").unwrap();
}
```

The service does not know HTTP. It knows that the user-registration decision is complete only after a welcome notification succeeds or reports an error.

## A Rust interface is a contract

A trait is not a marker that says “object-oriented interface.” It is a set of operations and promises:

```rust
trait Clock {
    fn now_millis(&self) -> u128;
}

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

A fixed clock can implement the same trait for tests:

```rust
struct FixedClock(u128);
impl Clock for FixedClock {
    fn now_millis(&self) -> u128 { self.0 }
}
```

Contract details include whether `now_millis` is monotonic, whether methods are thread-safe, and whether errors are recoverable. Unit tests should verify these expectations when they matter.

## Dependency inversion

In traditional Java, dependency inversion separates a high-level policy from its concrete low-level implementation. In Rust, a generic parameter or trait object can serve as a capability boundary.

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

The policy owns duplicate-registration rules. The repository owns lookup and storage. Neither one needs to know the other’s concrete technology.

## Generics versus trait objects

Generics make the relationship visible at compile time:

```rust
fn send_welcome<N: WelcomeNotifier>(notifier: &N, email: &str) {
    let _ = notifier.welcome(email);
}
```

Trait objects defer the implementation to runtime:

```rust
fn send_from_box(notifier: &dyn WelcomeNotifier, email: &str) {
    let _ = notifier.welcome(email);
}
```

Use generics for one concrete service graph, hot loops, and static dispatch. Use `dyn Trait` when implementations enter at runtime, plugin boundaries require varied types, or object storage is a genuine need. A trait object requires object safety and may prevent some generic methods.

## Constructor injection

Pass dependencies when the component is created:

```rust
struct Checkout<C, R> {
    clock: C,
    receipts: R,
}

trait ReceiptStore {
    fn record(&mut self, order_id: u64, timestamp: u128);
}

impl<C: Clock, R: ReceiptStore> Checkout<C, R> {
    fn complete(&mut self, order_id: u64) {
        self.receipts.record(order_id, self.clock.now_millis());
    }
}
```

Constructor injection makes dependencies visible and avoids hidden globals. It can create unwieldy constructors, so a builder or composition-root module may be appropriate once the graph becomes large.

## Avoiding artificial interfaces

A trait with one private implementation is often unnecessary. A pure function parameter can be smaller:

```rust
fn normalize_email(email: &str) -> String {
    email.trim().to_ascii_lowercase()
}

fn validate_and_register<F>(email: &str, register: F) -> Result<(), &'static str>
where
    F: FnOnce(&str) -> Result<(), &'static str>,
{
    let normalized = normalize_email(email);
    if normalized.is_empty() { return Err("email is required"); }
    register(&normalized)
}
```

Closures are suitable for a single injected operation. Traits communicate a larger capability or long-lived component.

## Composition root

A composition root creates concrete dependencies and connects them to policies:

```rust
struct RecordingRepository;
impl UserRepository for RecordingRepository {
    fn contains_email(&self, _email: &str) -> bool { false }
}

fn main() {
    let policy = RegistrationPolicy { users: RecordingRepository };
    println!("can register: {}", policy.can_register("ada@example.com"));
}
```

In a real application, this root is the place where configuration and concrete I/O implementations meet.

## Common mistakes

- Injecting a trait merely because unit tests could replace the implementation.
- Treating a trait object as the default form of every dependency.
- Making interfaces mirror a database or HTTP library.
- Using a broad trait for a caller that needs one operation.
- Hiding mutable dependencies in a constructor that is shared unexpectedly.

## Exercises

1. Add a fake clock and test an expiring session policy.
2. Convert a direct HTTP notifier into `WelcomeNotifier` plus an adapter.
3. Compare generic and trait-object implementations of a formatter.
4. Create a composition root that builds a repository and service.
5. Replace an injected one-method trait with a closure and explain the trade-off.

## Chapter summary

Dependency inversion moves high-level policies away from volatile implementation details. Dependency injection makes those dependencies explicit. Rust supports both with traits, generics, trait objects, closures, constructors, and composition roots. The smallest abstraction that expresses the real boundary is preferable to a permanent object-oriented-shaped interface.
