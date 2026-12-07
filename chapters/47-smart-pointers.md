# Chapter 47

# Smart Pointers as Architectural Choices

## Learning objectives
- use `Box`, `Rc`, `Arc`, and `Weak` deliberately;
- recognize heap indirection, shared ownership, and graph lifetimes;
- use weak references to break owner cycles;
- choose dispatch and allocation trade-offs;
- avoid smart pointers as default field types.

## Box

`Box<T>` gives one owner and heap storage:

```rust
enum Expr { Lit(i64), Neg(Box<Expr>) }
```

It solves recursive size and can own trait objects. A `Box<dyn T>` is runtime dispatch plus heap allocation.

## Rc and Arc

`Rc<T>` is for a shared owner in one thread. `Arc<T>` is for threads and atomically managed lifetime.

```rust
use std::sync::Arc;
let shared = Arc::new(String::from("stable"));
let copy = shared.clone();
```

## Weak

Use `Weak` for references that should not keep an owner alive:

```rust
use std::rc::{Rc, Weak};
struct Parent { child: Option<Rc<Child>> }
struct Child { parent: Option<Weak<Parent>> }
```

A weak reference must be upgraded and may disappear.

## Trade-offs

- `Box`: unique ownership and stable indirection.
- `Rc`/`Arc`: lifetime sharing.
- `Weak`: non-owning graph edge.
- Trait object: dynamic interface allocation.

## Exercises
1. Model a recursive expression with `Box`.
2. Replace a shared `Rc` with owned values.
3. Add weak parent pointers to a tree.
4. Compare `Arc` and plain cloning.
5. Explain why `Arc<Mutex<T>>` is a graph with synchronization.

## Chapter summary

Smart pointers encode ownership and lifetime. Select one for a specific graph or allocation problem, not as a general substitute for design.
