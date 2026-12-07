# Chapter 54

# Pinning and Self-Referential Constraints

## Learning objectives
- explain when a value cannot move;
- distinguish `Pin`, `Unpin`, and self-referential data;
- recognize why async futures use pinning;
- avoid unsafe pin implementations;
- choose heap pinning and safe abstractions.

## The future that stores references

Async state machines can contain references into other fields. A function must not move the future while those references are active.

Stable Rust provides safe `Box::pin` for heap-pinned values:

```rust
use std::future::Future;

async fn value() -> u64 { 42 }

fn main() {
    let future = Box::pin(value());
    println!("pinned future size allocated at runtime");
}
```

Most application code does not need to name `Pin`. It appears in generated futures and low-level type implementations.

## Unpin

Most ordinary Rust types implement `Unpin`, meaning pinning offers no immovable guarantee. Moving `Unpin` values remains safe.

## Unsafe warning

Implementing `Pin` or `Unpin` manually can violate memory safety assumptions. Prefer safe pinned box types and existing futures unless low-level expertise is required.

## Exercises
1. Explain what moving a future can break.
2. Use `Box::pin` around an async block.
3. Identify `Unpin` types in a low-level API.
4. Describe why self-references need pinning.
5. Avoid unsafe code and explain the boundary.

## Chapter summary

Pinning prevents safe code from moving a self-referential or generated future. Stable Rust exposes it for low-level design and async internals; most application code should consume futures through safe APIs.
