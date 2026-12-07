# Chapter 57

# Async Traits and Component Architecture

## Learning objectives
- build async component interfaces;
- select `async fn` traits or boxed futures;
- explain `Send` and dyn compatibility;
- isolate I/O adapters;
- name stable Rust support and ecosystem options.

## Native async traits

Modern Rust supports `async fn` in traits, with `Send` implications:

```rust
trait Repository: Send + Sync {
    async fn find(&self, id: u64) -> Result<String, &'static str>;
}

struct Memory;
impl Repository for Memory {
    async fn find(&self, id: u64) -> Result<String, &'static str> { Ok(id.to_string()) }
}
```

The trait may produce future types that require `Send` in a multithreaded runtime. Check runtime and trait-object requirements before choosing `dyn`.

## Async trait objects

For trait objects, stable Rust may require boxes or the ecosystem's `async_trait` pattern:

```rust
trait AsyncService {
    fn run<'a>(&'a self) -> std::pin::Pin<Box<dyn Future<Output = ()> + Send + 'a>>;
}
```

Native async trait objects remain edition/toolchain-sensitive. A project can use boxed futures explicitly if it does not depend on an ecosystem macro.

## Component boundaries

Keep async only at I/O boundaries and application orchestration. Pure state transitions should remain synchronous.

## Exercises
1. Implement an async repository adapter.
2. Compare native and boxed-future traits.
3. Add `Send` futures for a runtime.
4. Identify a pure core function.
5. Test cancellation in a fake adapter.

## Chapter summary

Async traits define I/O capabilities without duplicating service logic. Native async trait support is now the first option to evaluate; boxed futures and crate support solve compatibility and object-safety constraints. Send requirements belong in the runtime contract.
