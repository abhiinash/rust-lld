# Chapter 54

# Pinning and Self-Referential Constraints

## Learning objectives

By the end of this chapter, you should be able to:

- explain why some values must remain at a stable memory location;
- distinguish `Pin`, `Unpin`, and self-referential data;
- understand the difference between moving a pointer and moving the value it points to;
- recognise why async futures use pinning;
- understand the relationship between pinning and `PhantomPinned`;
- identify the boundaries where unsafe pin projections are required;
- choose safe heap pinning and existing abstractions instead of implementing pinning machinery unnecessarily.

## 1. The problem: when moving a value becomes dangerous

Rust allows values to move.

Consider:

```rust
let first = String::from("Rust");
let second = first;
```

Ownership moves from `first` to `second`. The string's internal allocation is managed by its ownership representation, and the variable holding that ownership has changed.

Moving values is a fundamental part of Rust's ownership model. Most types are designed so that moving them is perfectly safe.

But there is a special category of data whose correctness can depend on its memory location.

Imagine a structure that contains:

- a buffer;
- a pointer into that buffer.

Conceptually:

```text
Object
 ├── buffer
 └── pointer ──────┐
                   |
                   v
             buffer data
```

If the entire object moves, the buffer field moves with it. But the pointer may still contain the old address.

The pointer can now refer to an invalid location.

This is the central problem behind self-referential data: a value contains references or pointers whose validity depends on the location of other parts of that same value.

Rust's normal borrowing rules prevent many such structures from being created safely. However, low-level abstractions, asynchronous state machines, and certain data structures have legitimate reasons to require stable memory locations.

This is where pinning becomes useful.

## 2. What is pinning?

Pinning is a mechanism that provides a guarantee about the location of a value.

The standard library exposes it through:

```rust
use std::pin::Pin;
```

The important type is:

```rust
Pin<P>
```

Here, `P` is a pointer type, such as:

- `Box<T>`;
- `&mut T`;
- `&T`.

`Pin` wraps a pointer and provides guarantees about the value it points to.

For a type that does not implement `Unpin`, pinning guarantees that safe code cannot move the value out of its pinned location.

This is not the same as freezing the value.

A pinned value can still support operations that modify its contents, provided those operations do not violate its pinning invariants.

### What exactly is pinned?

Consider:

```rust
let value = Box::pin(String::from("Rust"));
```

The type is:

```rust
Pin<Box<String>>
```

There are two different things here:

1. The `Box` is a pointer that owns a heap allocation.
2. The `String` is the value stored in that allocation.

The `Pin` wrapper provides the pinning guarantee for the pointee.

Moving the `Pin<Box<String>>` handle is not the same as moving the `String` stored in the heap allocation.

For example:

```rust
let first = Box::pin(String::from("Rust"));

let second = first;
```

The owning handle moves, but the heap allocation remains at the same address.

This distinction is essential when reasoning about pinning.

**Pinning protects the location of the pointee, not the location of the pointer wrapper itself.**

## 3. The `Unpin` trait

Most ordinary Rust types implement `Unpin`.

A type that implements `Unpin` does not require the special immovability guarantee provided by pinning.

Even if an `Unpin` value is wrapped in `Pin`, safe code can still obtain mutable access or move the value out through APIs that permit it.

For example:

```rust
use std::pin::Pin;

fn main() {
    let mut value = Box::pin(String::from("Rust"));

    let unpinned: &mut String = Pin::get_mut(value.as_mut());

    unpinned.push_str(" programming");
}
```

This works because `String` implements `Unpin`.

The type does not rely on remaining at one memory address.

### `Unpin` and `!Unpin`

There are two important cases:

| Type category | Meaning |
|---|---|
| `Unpin` | Moving the value after pinning is safe |
| `!Unpin` | The value requires the pinning guarantee to remain at its pinned location |

`Unpin` is an auto trait. Rust automatically implements it for types whose components permit it, subject to the type's structure and other trait implementations.

A type containing a `!Unpin` field will generally also be `!Unpin`, unless its implementation explicitly changes that behaviour.

### Why would a type be `!Unpin`?

A type may be `!Unpin` because moving it after initialization would invalidate internal pointers or references.

Rust provides a marker type for opting out of automatic `Unpin` implementation:

```rust
use std::marker::PhantomPinned;
```

For example:

```rust
use std::marker::PhantomPinned;

struct PinnedData {
    value: String,
    _pin: PhantomPinned,
}
```

`PhantomPinned` is a zero-sized marker that prevents `PinnedData` from automatically implementing `Unpin`.

It does not pin the structure by itself.

It only makes the type `!Unpin`, allowing pinning APIs to enforce the required location guarantee once the value has actually been pinned.

This distinction matters:

- `PhantomPinned` opts out of `Unpin`.
- `Pin` establishes the pinning guarantee.
- The implementation must still preserve the invariants that make the guarantee necessary.

## 4. Demonstrating a pinned value

We can demonstrate the distinction between moving a pointer and moving its pointee.

```rust
use std::marker::PhantomPinned;
use std::pin::Pin;

struct PinnedData {
    value: String,
    _pin: PhantomPinned,
}

fn main() {
    let first = Box::pin(PinnedData {
        value: String::from("stable"),
        _pin: PhantomPinned,
    });

    let original_address: *const String = &first.value;

    // Move the Pin<Box<PinnedData>> handle.
    let second: Pin<Box<PinnedData>> = first;

    let current_address: *const String = &second.value;

    assert_eq!(original_address, current_address);
}
```

The important sequence is:

1. `PinnedData` is allocated on the heap and pinned.
2. We record the address of its `value` field.
3. We move the owning `Pin<Box<PinnedData>>` handle.
4. We inspect the field through the new handle.
5. The address remains the same.

The structure's location did not change when its owning handle moved.

This example demonstrates stable placement. It does not create a self-referential pointer or prove that arbitrary pointer operations are safe.

## 5. Self-referential structures

A self-referential structure is one in which a field refers to another part of the same structure.

A conceptual example:

```rust
struct SelfReferential {
    data: String,
    pointer: *const String,
}
```

The intended relationship is:

```text
SelfReferential
 ├── data: String
 └── pointer ───────> data
```

The pointer is supposed to refer to the `data` field inside the same object.

The problem is that Rust does not automatically update raw pointers when their containing object moves.

If the structure moves, the pointer can retain the old address.

A correct self-referential abstraction must therefore establish and preserve several invariants:

- the pointer must refer to the intended field;
- the referenced data must remain alive;
- the containing value must not move while the pointer is relied upon;
- the pointer must not be used after the referenced data becomes invalid;
- any mutation must preserve the validity of the relationship.

Pinning can help enforce the stable-location part of this contract.

However, it does not create the internal pointer automatically or prove that it is valid. Constructing and accessing self-referential structures often requires carefully encapsulated unsafe code.

This is why self-referential abstractions are considered advanced Rust design.

### Why not simply use references?

Ordinary references have borrowing rules that prevent many problematic self-referential structures from being constructed safely.

For example, storing a reference into another field of the same movable structure creates a difficult lifetime and movement problem.

A raw pointer can represent the internal relationship without expressing the same borrowing relationship in the type system, but this transfers responsibility to the abstraction's implementation.

Pinning can then help guarantee that the address relationship remains valid.

It is not a shortcut around ownership and borrowing. It is an additional guarantee that must be used correctly.

## 6. Why async futures use pinning

One of the most important practical applications of pinning is asynchronous Rust.

Consider:

```rust
async fn value() -> u64 {
    42
}
```

Calling an `async fn` does not immediately execute the function and return its final value.

Instead, it produces a future.

Conceptually:

```rust
let future = value();
```

The compiler transforms an async function into a state machine that implements the `Future` trait.

A simplified future interface looks like this:

```rust
use std::future::Future;
use std::pin::Pin;
use std::task::{Context, Poll};

trait Future {
    type Output;

    fn poll(
        self: Pin<&mut Self>,
        cx: &mut Context<'_>,
    ) -> Poll<Self::Output>;
}
```

The actual standard-library trait has this essential polling relationship.

Notice the receiver:

```rust
self: Pin<&mut Self>
```

The future is polled through a pinned mutable reference.

Why?

An async state machine may need to preserve internal relationships between its fields across suspension points.

For example, imagine an async operation that:

1. creates a local buffer;
2. obtains a reference to that buffer;
3. waits for another asynchronous operation;
4. resumes and uses the reference.

The compiler-generated future may need to store both the buffer and the reference as part of its state.

If the future moves after that internal reference has been established, the reference could become invalid.

Pinning provides the stable-location guarantee required by such generated state machines.

### Not every future is self-referential

It is important not to overgeneralise.

Not every future contains self-references or requires immovability.

Many futures implement `Unpin`.

However, the `Future` trait uses a pinned receiver because its interface must support futures that are `!Unpin` as well.

The executor or runtime handles the pinning requirement when polling a future.

Most application developers do not need to implement this machinery themselves.

## 7. `Box::pin`: safe heap pinning

The standard library provides:

```rust
Box::pin(value)
```

It allocates a value on the heap and returns a pinned owning pointer.

For example:

```rust
use std::future::Future;

async fn value() -> u64 {
    42
}

fn main() {
    let future = Box::pin(value());

    println!("Future is pinned on the heap");
}
```

The type is:

```rust
Pin<Box<impl Future<Output = u64>>>
```

The exact hidden future type is generated by the compiler.

`Box::pin` is useful when an API needs a pinned owning pointer, especially for futures that may be `!Unpin`.

### Why heap allocation?

A heap allocation gives the value a stable location independent of where the owning pointer is stored.

The pointer handle can move between variables, structures, or function calls while the allocation remains in place.

This makes `Pin<Box<T>>` a convenient way to establish a pinning guarantee.

However, heap allocation is not the only way to pin a value.

## 8. Stack pinning

Rust also supports pinning values on the stack through safe APIs.

The standard library provides the `pin!` macro:

```rust
use std::pin::pin;

async fn value() -> u64 {
    42
}

fn main() {
    let future = pin!(value());

    // `future` is a pinned mutable reference to the future.
}
```

The macro creates a pinned stack value and returns a pinned mutable reference to it.

This avoids the need for a heap allocation.

The stack-pinned value must still obey its pinning contract. In particular, the pinned value must not be moved out while it is `!Unpin`.

Stack pinning can be useful when:

- a value does not need to outlive the current stack frame;
- heap allocation is unnecessary;
- the API can work with a pinned mutable reference;
- the lifetime of the pinned value is clearly scoped.

The choice between stack and heap pinning depends on ownership, lifetime, and API requirements.

## 9. Pinning and field projection

Pinning a structure does not automatically make every field accessible as a pinned field through ordinary safe mutable access.

Consider:

```rust
struct Container {
    name: String,
    // Other fields...
}
```

If `Container` is `!Unpin` and pinned, its fields are part of the pinned structure.

A method receiving:

```rust
Pin<&mut Container>
```

cannot simply obtain an unrestricted `&mut Container` and move fields around.

Why?

Moving a field out could violate the location guarantee for that field if it is itself `!Unpin` and relies on pinning.

This creates a problem when implementing methods that need access to individual fields.

The process of obtaining a reference to a field from a pinned structure is called *pin projection*.

### Safe and unsafe projection

For an `Unpin` type, safe APIs can provide ordinary mutable access.

For a `!Unpin` type, obtaining a mutable reference to the underlying structure without preserving pinning invariants requires special care.

The standard library provides unsafe projection operations such as:

```rust
Pin::get_unchecked_mut
```

and:

```rust
Pin::map_unchecked_mut
```

These operations are unsafe because the caller must uphold the pinning contract.

A correct projection must ensure that a pinned field is not moved out or otherwise invalidated while it is relied upon.

### Projection libraries

Manually implementing pin projections is error-prone.

Libraries such as `pin-project` provide macros that generate safe projection code while enforcing the required constraints.

This is often preferable to writing unsafe projection logic manually.

The architectural lesson is that pinning is not only about allocating an object at a stable address. It also affects how the object's fields can be accessed and how its methods are implemented.

## 10. The drop guarantee

Pinning also has an important relationship with destruction.

For a pinned `!Unpin` value, the pinning contract includes a guarantee that the value will not be invalidated or moved out of its location before its destructor runs.

This matters for self-referential structures.

If a value contains pointers into itself, its destructor may need those relationships to remain valid while cleanup occurs.

However, pinning does not guarantee that an object remains at the same address forever.

Once the value has been destroyed, its storage can be released or reused.

The guarantee concerns the value's lifetime up to destruction, not the permanent reservation of a memory address.

Unsafe code that implements a pinned abstraction must respect the destruction contract as well as the movement restrictions.

## 11. What pinning does not do

Pinning is a specialised mechanism. It is useful to understand its boundaries.

### It does not prevent all mutation

A pinned value can still be mutated through APIs that preserve its pinning invariants.

### It does not automatically make a type self-referential

`Pin` does not create internal pointers or references.

### It does not make raw pointers safe

A raw pointer can still be dangling, invalid, or incorrectly aliased.

### It does not mean every future needs heap allocation

Many futures are `Unpin`, and stack pinning is also available.

### It does not make every field independently pinned through ordinary references

Field projection must preserve the pinning contract.

### It does not prevent moving the pointer handle

For example, moving a `Pin<Box<T>>` does not move the heap-allocated `T`.

Understanding these boundaries prevents the common misconception that `Pin` is simply a general-purpose immovable-object wrapper.

## 12. Unsafe implementation boundaries

The standard library provides the pinning abstraction, but implementing a custom pinned type may require unsafe code.

The most sensitive areas include:

- creating self-referential pointers;
- projecting pinned references to fields;
- implementing custom pointer types used with `Pin`;
- ensuring destructors preserve required invariants;
- preventing safe callers from moving a `!Unpin` value out of its pinned location.

A particularly important distinction concerns `Unpin`.

It is possible to implement `Unpin` explicitly for a type. Doing so is not itself an unsafe operation, but it is a semantic promise that moving the value is safe.

If the type relies on remaining at a stable address, incorrectly implementing `Unpin` can undermine its safety guarantees.

Do not opt a self-referential type into `Unpin` unless moving it is genuinely safe.

Likewise, do not use unsafe pin-projection functions unless the implementation can prove that all pinning invariants remain satisfied.

For most application code, prefer:

- `Box::pin`;
- `std::pin::pin!`;
- safe future and stream abstractions;
- established pin-projection libraries when implementing pinned structures.

Most developers should consume pinning-aware APIs rather than build their own pinning infrastructure.

## 13. Pinning as an architectural decision

Pinning is not a feature that should be added to every structure.

It belongs at boundaries where stable memory location is part of the abstraction's correctness.

Examples include:

- compiler-generated async futures;
- self-referential data structures;
- low-level asynchronous I/O abstractions;
- intrusive data structures;
- types that maintain internal address-sensitive relationships.

Before introducing pinning, ask:

1. Does this type actually depend on its memory location?
2. Can the design avoid internal self-references?
3. Can ownership or borrowing express the relationship more simply?
4. Is stack pinning sufficient, or is an owning pinned allocation needed?
5. Can an existing safe abstraction handle the requirement?
6. Which component is responsible for preserving the pinning invariant?

If a type does not depend on its address, pinning adds complexity without providing a useful guarantee.

## 14. Common mistakes

### Mistake 1: Thinking `Pin` prevents every move

Pinning prevents safe code from moving a `!Unpin` pointee out of its pinned location. Moving the pointer handle is still allowed.

### Mistake 2: Assuming `PhantomPinned` pins a value

`PhantomPinned` only prevents automatic implementation of `Unpin`. The value must still be placed into a pinned location.

### Mistake 3: Assuming every async future needs `Pin<Box<_>>`

Many futures implement `Unpin`, and executors or runtimes often handle pinning internally. Do not add heap allocation without a reason.

### Mistake 4: Treating pinning as a replacement for ownership

Pinning does not manage ownership, validate pointers, or replace borrowing rules.

### Mistake 5: Ignoring field projection

A pinned structure may contain fields that must not be moved. Accessing those fields through pinned references requires a correct projection strategy.

### Mistake 6: Incorrectly implementing `Unpin`

A type that relies on its address remaining stable must not claim that it is safe to move.

### Mistake 7: Writing unsafe pinning code unnecessarily

Pinning abstractions are difficult to implement correctly. Prefer established safe APIs unless low-level requirements justify the additional responsibility.

## 15. Exercises

1. **Moving a future:** Explain what could break if a future containing internal references were moved after those references had been established. Describe how pinning prevents that movement through safe APIs.

2. **Heap pinning:** Use `Box::pin` around an async block. Identify the type of the resulting value and explain which part remains at a stable address when the owning handle moves.

3. **Identifying `Unpin`:** Identify ordinary types that implement `Unpin` in a low-level API. Explain why pinning such types does not provide the same immovability guarantee as pinning a `!Unpin` type.

4. **Self-referential data:** Describe a structure with a pointer into one of its own fields. Explain why moving the structure can invalidate that pointer and which invariants a pinned implementation must preserve.

5. **Unsafe boundary:** Describe a pinning operation that requires unsafe code, such as field projection. Explain what the implementation must guarantee and why an ordinary application should prefer a safe abstraction.

## Chapter summary

Pinning provides a stable-location guarantee for values that must not be moved after being pinned.

`Pin<P>` wraps a pointer and enforces the pinning contract for its pointee. The `Unpin` trait determines whether the special immovability guarantee is necessary. Most ordinary Rust types implement `Unpin`, while types that depend on their address can use `PhantomPinned` to opt out of automatic `Unpin` implementation.

Pinning is especially important for compiler-generated asynchronous futures, which may contain internal references across suspension points. It also supports carefully designed self-referential abstractions.

`Box::pin` provides safe heap pinning, while `std::pin::pin!` supports stack pinning. More advanced operations, particularly field projection and self-referential pointer construction, require careful preservation of the pinning contract.

**Pinning is not a general-purpose way to prevent movement. It is a precise guarantee for abstractions whose correctness depends on a value remaining at a stable memory location.**