# Chapter 43

# Designing Stable Public Interfaces

## Learning objectives
- separate public API meaning from implementation;
- use semver-compatible evolution techniques;
- prefer additions and capability traits;
- hide unstable representations;
- document ownership and failure guarantees.

## The public struct that became too public

A public struct exposes database IDs and mutable fields. A representation change breaks downstream code.

```rust
mod public_api {
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct ClientId(u64);

    impl ClientId {
        pub fn new(value: u64) -> Result<Self, &'static str> { if value == 0 { Err("zero ID") } else { Ok(Self(value)) } }
    }

    pub trait ClientLookup { fn name(&self, id: ClientId) -> Option<String>; }
}
```

A private tuple field hides storage while a constructor validates it.

## API stability rules

- Add enum variants can break exhaustive external matches.
- Adding required trait methods is breaking.
- Adding fields to public structs is often breaking.
- Return `impl Trait` only when the type's purpose is stable.
- Document panic, blocking, async, and lifetime behavior.

## Evolution

Use default trait methods carefully. Add a new capability trait rather than changing one large trait. Provide conversion and migration methods for domain types.

## Exercises
1. Add a field to a public struct without breaking construction.
2. Extend a trait compatibly.
3. Hide a `HashMap` behind `get` and `insert`.
4. Define semver policy for enum variants.
5. Write an API documentation example.

## Chapter summary

Stable APIs protect meaning and invariants rather than implementation details. Private fields, focused traits, additions, and explicit migration make evolution safer. Public Rust APIs must document ownership, dispatch, and failure behavior.

## Part V complete

The next part examines ownership, lifetimes, type-level design, concurrency, async systems, cancellation, and backpressure.
