# Chapter 51

# Phantom Types

## Learning objectives
- explain `PhantomData`;
- encode units or states without storage;
- manage variance and ownership relationships;
- avoid marker types that add no contract;
- recognize API-level phantom types.

## The state tag

```rust
use std::marker::PhantomData;

struct Draft; struct Sent;
struct Letter<S> { body: String, state: PhantomData<S> }

impl Letter<Draft> {
    fn send(self) -> Letter<Sent> { Letter { body: self.body, state: PhantomData } }
}
```

The marker does not occupy runtime storage. It makes the generic state part of the type.

## Unit types

```rust
struct Pixels;
struct Points;
struct Length<Unit> { value: f64, unit: std::marker::PhantomData<Unit> }
```

The generic prevents mixing unit families.

## Variance and ownership

Phantom types can influence lifetime or ownership relationships. Standard APIs use marker types to model borrowing, thread capabilities, and type families. Unnecessary markers make function signatures harder to read.

## Exercises
1. Create pixel and rem length types.
2. Add a phantom state to a socket.
3. Explain why no runtime field stores the state.
4. Compare phantom and enum state.
5. Review whether a generic parameter is used by a public method.

## Chapter summary

Phantom types encode compile-time relationships without runtime storage. `PhantomData` is also a tool for lifetimes and auto traits, so marker state should be used carefully.
