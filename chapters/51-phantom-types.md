# Chapter 51

# Phantom Types

## Learning objectives

By the end of this chapter, you should be able to:

- explain the purpose of `PhantomData`;
- encode units, states, and other compile-time relationships without storing marker values;
- distinguish phantom types from newtypes, ordinary fields, and runtime state;
- understand how phantom markers influence variance, ownership relationships, and auto traits;
- decide when a phantom type strengthens an API contract and when it only adds complexity.

## 1. The problem: information that matters to the compiler but not at runtime

Consider a type representing a length:

```rust
struct Length {
    value: f64,
}
```

It stores a number, but the type does not tell us what that number measures. Is it a distance in meters, a measurement in pixels, or a value in points?

We could create separate newtypes:

```rust
struct Meters(f64);
struct Pixels(f64);
```

That is a good solution when we want distinct domain types. But sometimes we want a reusable generic type whose representation stays the same while its meaning changes according to a type parameter.

For example:

```rust
struct Length<Unit> {
    value: f64,
}
```

This expresses the intended relationship, but Rust reports an error: the type parameter `Unit` is never used.

The compiler needs to know how `Unit` participates in the definition of `Length`. We do not necessarily want to store a `Unit` value, though. We only want its type to distinguish one kind of length from another.

This is the problem solved by `PhantomData`.

## 2. What is `PhantomData`?

`PhantomData<T>` is a zero-sized marker type provided by the standard library:

```rust
use std::marker::PhantomData;
```

It allows a type to express a relationship with another type or lifetime even when it stores no ordinary value of that type.

We can now define our generic length:

```rust
use std::marker::PhantomData;

struct Pixels;
struct Points;

struct Length<Unit> {
    value: f64,
    unit: PhantomData<Unit>,
}
```

The `unit` field does not contain a `Pixels` or `Points` value. It is a marker that tells the compiler that `Length<Unit>` is related to `Unit`.

We can construct values of each type:

```rust
let screen_width: Length<Pixels> = Length {
    value: 1920.0,
    unit: PhantomData,
};

let document_width: Length<Points> = Length {
    value: 720.0,
    unit: PhantomData,
};
```

These are different types:

```rust
Length<Pixels>
Length<Points>
```

Consequently, a function that expects one cannot accidentally receive the other.

The important distinction is:

- `value` stores the actual measurement.
- `Unit` carries the compile-time meaning.
- `PhantomData<Unit>` establishes the relationship without storing a `Unit` instance.

### Does `PhantomData` occupy memory?

No. `PhantomData<T>` is a zero-sized type (ZST).

A zero-sized field does not add ordinary runtime storage to the containing structure. However, this does not mean the marker is meaningless to the compiler. Its presence can affect type checking, variance, drop checking, and automatic trait implementations.

That distinction is central to understanding phantom types:

**A marker can have no runtime storage while still having important compile-time consequences.**

## 3. Phantom types for units of measurement

Let's develop the measurement example further.

```rust
use std::marker::PhantomData;

struct Pixels;
struct Rem;

struct Length<Unit> {
    value: f64,
    unit: PhantomData<Unit>,
}

impl<Unit> Length<Unit> {
    fn new(value: f64) -> Self {
        Self {
            value,
            unit: PhantomData,
        }
    }

    fn value(&self) -> f64 {
        self.value
    }
}

fn main() {
    let width = Length::<Pixels>::new(1920.0);
    let spacing = Length::<Rem>::new(2.0);

    println!("{}", width.value());
    println!("{}", spacing.value());
}
```

The same generic structure represents both measurements, but the type parameter preserves their distinction.

We can also require a specific unit in a function:

```rust
fn render_width(width: Length<Pixels>) {
    println!("Rendering width: {}", width.value());
}
```

Passing `Length<Rem>` to this function is a compile-time type error.

The generic parameter is not merely documentation. It participates in the function's contract.

### What about converting between units?

Phantom types prevent accidental mixing, but they do not automatically implement unit conversion.

For example, converting pixels to rem requires additional information, such as the relevant root font size. The conversion should be an explicit operation with a clearly defined policy.

This is an important design principle: **a type can prevent invalid combinations without automatically knowing how to transform one valid value into another.**

### When this approach is useful

Phantom unit parameters can be useful in:

- graphics and rendering systems;
- physics and simulation software;
- geometry libraries;
- financial or measurement APIs;
- systems that handle several coordinate spaces;
- APIs where values share a representation but have different meanings.

For simpler domains, separate newtypes may be easier to understand. Phantom types become attractive when a reusable generic abstraction is genuinely useful.

## 4. Phantom types for compile-time states

A phantom type can also represent a state that matters to the API but does not need to exist as a runtime value.

Consider a letter that can be drafted and then sent.

```rust
use std::marker::PhantomData;

struct Draft;
struct Sent;

struct Letter<State> {
    body: String,
    state: PhantomData<State>,
}

impl Letter<Draft> {
    fn new(body: String) -> Self {
        Self {
            body,
            state: PhantomData,
        }
    }

    fn edit(&mut self, new_body: String) {
        self.body = new_body;
    }

    fn send(self) -> Letter<Sent> {
        Letter {
            body: self.body,
            state: PhantomData,
        }
    }
}

impl Letter<Sent> {
    fn body(&self) -> &str {
        &self.body
    }
}

fn main() {
    let draft = Letter::<Draft>::new(
        String::from("Hello"),
    );

    let sent = draft.send();

    println!("{}", sent.body());
}
```

The type changes when the transition occurs:

```text
Letter<Draft> → Letter<Sent>
```

The `send` method consumes the draft and returns a sent letter. Since the method is implemented only for `Letter<Draft>`, it cannot be called on a `Letter<Sent>`.

The compiler helps enforce the permitted sequence of operations.

Notice what is stored:

- The letter's body is real runtime data.
- The state marker is compile-time information.
- No runtime `Draft` or `Sent` value is required.

This is closely related to the Type-State Pattern from Chapter 49. The distinction is that this chapter focuses on the marker mechanism that can implement such a design.

### Phantom state versus runtime state

There are two common ways to represent state.

**Runtime state:**

```rust
enum LetterState {
    Draft,
    Sent,
}

struct RuntimeLetter {
    body: String,
    state: LetterState,
}
```

Here, the state is an actual value. The program can inspect it at runtime and decide what to do.

**Compile-time state:**

```rust
struct Draft;
struct Sent;

struct TypedLetter<State> {
    body: String,
    state: PhantomData<State>,
}
```

Here, the state is represented by the type parameter. Different states are different Rust types.

| Consideration | Runtime enum | Phantom state |
|---|---|---|
| State representation | Runtime value | Type parameter |
| State inspection | At runtime | Through the static type |
| Invalid operation prevention | Usually runtime checks | Can be enforced at compile time |
| Number of states | Can change dynamically | Defined by available types |
| Runtime state storage | Usually required | Marker adds no storage |
| Flexibility | More dynamic | More restrictive |

Neither approach is universally superior.

Use a runtime enum when the state can change dynamically, needs to be inspected, or comes from external data.

Use phantom states when the permitted operations depend on a state that can be represented statically and the API benefits from rejecting invalid operations during compilation.

## 5. Phantom types and newtypes are not the same thing

Chapter 50 introduced newtypes: wrapping an existing representation in a distinct type to give it domain meaning.

For example:

```rust
struct UserId(u64);
struct OrderId(u64);
```

These types store their underlying values. They are different types even though their internal representations are identical.

A phantom type works differently:

```rust
use std::marker::PhantomData;

struct User;
struct Order;

struct Identifier<Kind> {
    value: u64,
    kind: PhantomData<Kind>,
}
```

Here, `Identifier<User>` and `Identifier<Order>` share the same generic representation but have different compile-time identities.

| Newtype | Phantom type |
|---|---|
| Wraps a concrete representation | Associates a type parameter with a representation |
| Usually stores the wrapped value | Marker itself stores no value |
| Separates domain values | Encodes compile-time relationships |
| Can enforce domain-specific construction | Can distinguish generic variants of a type |

These techniques can also be combined. A phantom generic type can contain a newtype as its representation when that makes the domain model clearer.

Do not introduce phantom parameters just because a type can be made generic. The generic relationship should express a real constraint or useful distinction.

## 6. Variance: how generic types relate to subtyping

One of the more advanced roles of `PhantomData` is influencing variance.

Variance describes how a generic type behaves when one of its type parameters is replaced with a related type. This becomes especially important with lifetimes and references.

You do not need to master variance to use simple phantom state markers. However, it matters when designing abstractions involving borrowed data, raw pointers, or lifetime parameters.

### Covariance

A type is covariant over a parameter when a subtype relationship can be preserved in the same direction.

For example, shared references are covariant over their lifetime:

```rust
&'long T
```

can be used where a shorter-lived shared reference is expected, provided the referenced data and other conditions permit it.

`PhantomData<T>` is covariant over `T`.

Likewise, `PhantomData<&'a T>` is covariant over both the lifetime `'a` and `T`.

### Contravariance

Contravariance reverses the direction of the relationship. Function argument positions are the classic example.

`PhantomData<fn(T)>` is contravariant over `T`.

### Invariance

An invariant parameter cannot be substituted in either direction through that type relationship.

For example, `Cell<T>` is invariant over `T`, so `PhantomData<Cell<T>>` is invariant over `T`.

### A practical reference table

| Marker form | Variance over `T` |
|---|---|
| `PhantomData<T>` | Covariant |
| `PhantomData<&'a T>` | Covariant |
| `PhantomData<fn(T)>` | Contravariant |
| `PhantomData<fn() -> T>` | Covariant |
| `PhantomData<Cell<T>>` | Invariant |

These are properties of the types used inside `PhantomData`, not arbitrary annotations that can be selected without considering the abstraction's semantics.

Do not choose a marker form merely to make a compiler error disappear. Its variance should accurately represent how the enclosing type uses the parameter.

For most ordinary application code, `PhantomData<T>` is the natural starting point. The other forms belong to more specialised generic and low-level API design.

## 7. Ownership relationships and `PhantomData`

`PhantomData` also tells the compiler about a logical relationship between a type and its generic parameter.

This matters because Rust considers more than the fields that occupy memory when checking certain properties.

For example, imagine a structure that stores a raw pointer:

```rust
use std::marker::PhantomData;

struct Borrowed<T> {
    pointer: *const T,
    marker: PhantomData<T>,
}
```

The structure does not contain an ordinary `T` value. Nevertheless, the marker expresses that `Borrowed<T>` has a logical relationship with `T`.

This can influence:

- variance;
- drop checking;
- automatic trait implementations such as `Send` and `Sync`.

### What does that mean for `Send` and `Sync`?

Rust automatically implements certain traits for a type when its fields satisfy the required conditions.

Adding `PhantomData<T>` makes the marker's relationship with `T` relevant to those calculations.

For example, if an abstraction logically owns or depends on a `T`, it may be important that its thread-safety properties reflect the properties of `T`.

However, the exact result depends on the marker form and the other fields. `PhantomData<T>` is not a universal way to make a type thread-safe, nor does it make an unsafe pointer safe to dereference.

A raw pointer still requires a correct safety argument. The marker does not create a valid reference, extend a lifetime, or guarantee that the pointed-to allocation remains alive.

### Ownership is a semantic contract

When designing a low-level abstraction, ask:

1. Does this structure logically own a `T`?
2. Does it merely borrow a `T`?
3. Does it contain a pointer whose validity depends on a lifetime?
4. Should its `Send` and `Sync` behaviour depend on `T`?
5. What guarantees does the abstraction actually provide?

The marker should describe the real relationship. It should not be selected as a workaround for compiler restrictions.

This is particularly important in unsafe abstractions, where incorrect ownership or lifetime modelling can undermine the safety of the public API.

## 8. Phantom lifetimes

A phantom marker can also associate a structure with a lifetime.

Consider a type that stores a raw pointer but is logically tied to a borrowed value:

```rust
use std::marker::PhantomData;

struct View<'a, T> {
    pointer: *const T,
    lifetime: PhantomData<&'a T>,
}
```

The lifetime marker expresses that `View<'a, T>` is associated with a shared borrow of `T` lasting for `'a`.

This can help the compiler enforce the intended lifetime relationship in the surrounding abstraction.

However, there is an important limitation:

**A lifetime marker does not make a raw pointer valid.**

The implementation must still ensure that:

- the pointer is non-dangling whenever it is used;
- the referenced value remains alive for the required duration;
- aliasing and mutation rules are respected;
- any unsafe operations satisfy Rust's safety requirements.

`PhantomData<&'a T>` communicates a relationship to the compiler. It does not perform runtime lifetime management or validate a pointer.

This technique is useful in carefully designed low-level abstractions, but ordinary application code should prefer actual references when possible.

## 9. Phantom types and API design

Phantom types can improve an API when a distinction matters to callers but does not need a runtime representation.

For example, a networking abstraction might distinguish between an unbound and a bound socket:

```rust
use std::marker::PhantomData;

struct Unbound;
struct Bound;

struct Socket<State> {
    state: PhantomData<State>,
    // A real implementation would store the socket resource here.
}

impl Socket<Unbound> {
    fn bind(self) -> Socket<Bound> {
        Socket {
            state: PhantomData,
        }
    }
}

impl Socket<Bound> {
    fn accept(&self) {
        // Only a bound socket exposes this operation.
    }
}
```

This is an illustrative API model, not a complete networking implementation.

The important point is that `accept` exists only for `Socket<Bound>`. The type system can prevent callers from invoking it on `Socket<Unbound>`.

A production implementation would also need to store and correctly transfer the actual socket resource. The marker represents the API state, not the operating system resource itself.

### When a phantom type improves an API

It is useful when:

- two values share the same representation but must not be confused;
- an operation is valid only in a particular compile-time state;
- a lifetime relationship must be represented without storing a reference;
- a generic type parameter expresses a meaningful relationship;
- the distinction can be established at construction or transition boundaries.

### When it makes an API worse

Avoid phantom types when:

- the state genuinely changes dynamically;
- callers need to inspect or serialise the state as a runtime value;
- the marker does not prevent an actual category of mistakes;
- a newtype or ordinary field expresses the concept more clearly;
- the number of generic state combinations makes the API difficult to use.

A public API should make valid operations easy to discover and invalid operations difficult to express. Phantom types are useful only when they improve that balance.

## 10. Common mistakes

### Mistake 1: Assuming zero-sized means irrelevant

`PhantomData` adds no ordinary runtime storage, but it can affect compiler reasoning. Treating it as a meaningless placeholder misses its purpose.

### Mistake 2: Using phantom types for every state

Not every state belongs in the type system. If a program needs to inspect and change states dynamically, a runtime enum may be simpler and more appropriate.

### Mistake 3: Assuming a marker makes unsafe code safe

A phantom lifetime does not validate a pointer. A phantom ownership marker does not automatically manage an allocation. The implementation must uphold the actual safety invariants.

### Mistake 4: Using generic parameters without a meaningful contract

A generic marker should communicate a distinction that matters to the API. Otherwise, it increases complexity without providing a useful guarantee.

### Mistake 5: Confusing phantom state with stored state

A `Letter<Draft>` does not contain a runtime `Draft` object. The state is encoded in the type. If runtime inspection is required, use an actual value.

### Mistake 6: Choosing variance without understanding the relationship

Different `PhantomData` forms express different relationships. Using a marker with the wrong variance can make a low-level abstraction unsound or unnecessarily restrictive.

## 11. Exercises

1. **Unit-safe measurements:** Create `Pixels` and `Rem` marker types. Implement a generic `Length<Unit>` using `PhantomData`. Add a function that accepts only pixel measurements and explain why a rem measurement cannot be passed to it.

2. **Phantom socket state:** Create `Socket<Unbound>` and `Socket<Bound>`. Add a transition from unbound to bound and make an operation available only after binding. Explain which parts of a real socket implementation would need runtime storage.

3. **Zero-sized markers:** Explain why `PhantomData<State>` does not need to store a `State` value. Then explain why the marker can still affect compiler behaviour.

4. **Phantom state versus enum state:** Model the same workflow using a runtime enum and using phantom types. Compare their flexibility, runtime representation, and ability to prevent invalid operations.

5. **Generic API review:** Consider a public generic structure with a type parameter that is not used by any stored field. Explain why Rust rejects an unused generic parameter and when `PhantomData` is an appropriate solution. Give an example where adding the marker would be unnecessary complexity.

## Chapter summary

Phantom types encode compile-time relationships without requiring runtime storage for the marker itself.

`PhantomData<T>` allows a generic structure to express a relationship with a type or lifetime. This can distinguish units, model protocol states, and influence compiler reasoning about variance, ownership, drop checking, and automatic traits.

But phantom types are not a replacement for runtime state, actual references, or correct memory management. They do not automatically validate pointers or make unsafe code safe.

Use them when a compile-time distinction provides a meaningful guarantee to the API. Prefer a newtype, ordinary field, or runtime enum when that expresses the domain more clearly.

**The goal is not to put every possible rule into the type system. It is to encode the rules that genuinely benefit from being enforced before the program runs.**