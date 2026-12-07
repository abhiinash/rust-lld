# Chapter 50

# Newtypes and Domain-Specific Types

## Learning objectives

By the end of this chapter, you should be able to:

- wrap primitive values with domain-specific meaning;
- prevent accidental mixing of identifiers, units, and quantities;
- distinguish newtypes from type aliases and ordinary structs;
- implement constructors that validate values;
- expose only the conversions an API actually needs;
- implement domain-specific formatting and arithmetic;
- understand the trade-offs of adding wrapper types;
- use newtypes to make public APIs harder to misuse.

## 1. The problem: primitives do not communicate meaning

Consider a function that calculates speed:

```rust
fn speed(distance: u32, time: u32) -> f64 {
    distance as f64 / time as f64
}
```

It appears straightforward.

But what do `distance` and `time` represent?

- Is distance measured in meters or kilometers?
- Is time measured in seconds or minutes?
- Can the caller accidentally reverse the arguments?
- What happens if time is zero?

The compiler sees two `u32` values. It does not know their domain meanings.

Consider:

```rust
fn main() {
    let distance = 100;
    let time = 10;

    println!("{}", speed(time, distance));
}
```

This compiles.

The caller has reversed the arguments, but both values have the same primitive type.

The problem is not that Rust lacks type safety. The problem is that the API has not expressed enough information for the type system to distinguish these values.

We can improve the design by introducing newtypes.

## 2. What is a newtype?

A newtype is a wrapper type containing a value of another type, usually a single field.

For example:

```rust
struct Meters(u32);
struct Seconds(u32);
```

Both types wrap `u32`, but they are distinct types.

The compiler does not treat them as interchangeable merely because they have the same internal representation.

We can now write:

```rust
struct Speed;

impl Speed {
    fn meters_per_second(
        meters: Meters,
        seconds: Seconds,
    ) -> f64 {
        meters.0 as f64 / seconds.0 as f64
    }
}
```

Usage:

```rust
fn main() {
    let distance = Meters(100);
    let time = Seconds(10);

    let result = Speed::meters_per_second(distance, time);

    println!("{result}");
}
```

This makes the units explicit.

Now consider reversing the arguments:

```rust,compile_fail
Speed::meters_per_second(Seconds(10), Meters(100));
```

The compiler rejects the call because the function expects `Meters` followed by `Seconds`.

The underlying values are both `u32`, but their domain meanings are different.

**A newtype makes a distinction visible to the compiler that would otherwise exist only in the programmer's head.**

## 3. Newtypes versus type aliases

It is important not to confuse a newtype with a type alias.

Consider:

```rust
type UserId = u64;
type OrderId = u64;
```

These are aliases.

They provide alternative names for the same underlying type.

The compiler still treats both as `u64`.

This means:

```rust
fn load_user(id: UserId) {}

fn main() {
    let order_id: OrderId = 42;

    load_user(order_id);
}
```

This is allowed because `UserId` and `OrderId` are both aliases for `u64`.

Now compare that with newtypes:

```rust
struct UserId(u64);
struct OrderId(u64);
```

These are distinct types.

A function accepting `UserId` cannot accidentally receive an `OrderId`.

| Property | Type alias | Newtype |
|---|---|---|
| Creates a distinct type | No | Yes |
| Prevents mixing underlying values | No | Yes |
| Adds a separate wrapper type | No | Yes |
| Can have its own methods | No separate inherent implementation | Yes |
| Can implement domain-specific traits | Not independently of the underlying type | Yes |

Use a type alias when you want another name for an existing type.

Use a newtype when you want the compiler to enforce a distinction.

## 4. Newtypes for identifiers

Identifiers are one of the most practical applications of newtypes.

Consider a system with users and orders.

A simple design might use:

```rust
fn get_user(id: u64) {}

fn get_order(id: u64) {}
```

Both functions accept the same primitive type.

A caller can accidentally pass an order ID to the user lookup function.

```rust
let order_id = 500;

get_user(order_id);
```

Nothing in the type system distinguishes the identifiers.

Instead:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct UserId(u64);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct OrderId(u64);

fn get_user(id: UserId) {}

fn get_order(id: OrderId) {}
```

Now:

```rust,compile_fail
let order_id = OrderId(500);

get_user(order_id);
```

The compiler rejects the call.

### Why is this valuable?

In a large application, identifiers travel through many layers:

- HTTP handlers;
- service functions;
- repositories;
- database queries;
- event messages;
- background jobs.

If all identifiers are represented as `u64` or `String`, it is easy to accidentally use the wrong one.

Newtypes make those distinctions explicit at every function boundary.

They also communicate intent in function signatures:

```rust
fn cancel_order(order_id: OrderId) {}
fn suspend_user(user_id: UserId) {}
```

A reader does not have to guess what each integer represents.

### Deriving common traits

A newtype does not automatically inherit the traits of its inner value.

For example, if the inner value is a `u64`, the wrapper does not automatically become `Copy`, `Hash`, or `Display`.

You must implement or derive the traits that make sense:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct UserId(u64);
```

This is deliberate.

The wrapper has its own public behaviour and should expose only the capabilities that are appropriate for its domain.

## 5. Newtypes for units of measurement

The meter-and-seconds example illustrates a broader problem: values with identical primitive representations can have incompatible meanings.

Consider:

- meters and kilometers;
- seconds and milliseconds;
- kilograms and grams;
- pixels and points;
- Celsius and Fahrenheit;
- bytes and kilobytes.

All may be represented using integers or floating-point numbers.

But the mathematical operations performed on them are not always interchangeable.

### 5.1 Preventing unit confusion

```rust
#[derive(Debug, Clone, Copy, PartialEq)]
struct Meters(f64);

#[derive(Debug, Clone, Copy, PartialEq)]
struct Seconds(f64);

#[derive(Debug, Clone, Copy, PartialEq)]
struct MetersPerSecond(f64);

fn calculate_speed(
    distance: Meters,
    time: Seconds,
) -> MetersPerSecond {
    MetersPerSecond(distance.0 / time.0)
}
```

The function communicates its expected units.

However, there is still a problem: dividing by zero.

Newtypes distinguish the units, but they do not automatically guarantee that the values are valid.

We need validation as well.

### 5.2 Modelling valid quantities

We can prevent zero duration from being constructed through the public API:

```rust
#[derive(Debug, Clone, Copy, PartialEq)]
struct Seconds(f64);

impl Seconds {
    fn new(value: f64) -> Option<Self> {
        if value.is_finite() && value > 0.0 {
            Some(Self(value))
        } else {
            None
        }
    }
}
```

Now callers must handle the possibility that the duration is invalid.

A speed calculation can operate on the validated value.

This illustrates two separate benefits:

- the newtype distinguishes the unit;
- the constructor enforces a validity rule.

A newtype is not automatically a validated type. The API must enforce the invariant.

## 6. Validated newtypes

Some values have a restricted valid range.

Consider a percentage.

A percentage should be between 0 and 100.

Using a plain `u8` allows values such as 150.

```rust
let percentage: u8 = 150;
```

The compiler accepts it because 150 is a valid `u8`.

We can define a newtype:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Percentage(u8);

impl Percentage {
    fn new(value: u8) -> Option<Self> {
        (value <= 100).then_some(Self(value))
    }

    fn value(self) -> u8 {
        self.0
    }
}
```

Usage:

```rust
fn main() {
    let valid = Percentage::new(75);
    let invalid = Percentage::new(150);

    assert!(valid.is_some());
    assert!(invalid.is_none());
}
```

The constructor is the validation boundary.

The private tuple field prevents callers outside the defining module from constructing an invalid percentage directly.

This is important.

If the field were public:

```rust
struct Percentage(pub u8);
```

then callers could bypass the constructor:

```rust
let invalid = Percentage(150);
```

The invariant would no longer be enforced.

### 6.1 `Option` versus `Result`

The constructor above returns:

```rust
Option<Percentage>
```

This is appropriate when the caller only needs to know whether the value is valid.

For more descriptive validation failures, use `Result`:

```rust
#[derive(Debug)]
enum PercentageError {
    OutOfRange,
}

impl Percentage {
    fn try_new(value: u8) -> Result<Self, PercentageError> {
        if value <= 100 {
            Ok(Self(value))
        } else {
            Err(PercentageError::OutOfRange)
        }
    }
}
```

The choice depends on the API.

Use `Option` when failure simply means no valid value could be constructed.

Use `Result` when callers need to understand why construction failed.

### 6.2 The invariant must survive every public operation

A validated newtype is useful only if its invariant remains protected.

Suppose a type guarantees that a value is positive.

If the type exposes a public mutable field, callers can invalidate it after construction.

Likewise, if it provides an unrestricted mutable accessor to its inner value, the constructor's guarantee becomes meaningless.

A robust validated type should control:

- construction;
- mutation;
- conversion;
- deserialization;
- any other way values enter the type.

The invariant is a property of the entire API, not just the constructor.

## 7. Newtypes for money

Money is another good example of why primitive types are often insufficient.

A simplistic representation might use:

```rust
struct Account {
    balance: f64,
}
```

This raises several questions:

- Which currency is represented?
- How many decimal places are supported?
- Can the balance become negative?
- How should rounding work?
- Is floating-point precision acceptable?

For many financial applications, binary floating-point is unsuitable for representing exact decimal monetary amounts.

A simple alternative is to represent money in the smallest supported currency unit.

For example, an amount of ₹125.50 can be represented as 12,550 paise.

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Rupees {
    paise: i64,
}
```

We can restrict construction:

```rust
#[derive(Debug)]
enum MoneyError {
    NegativeAmount,
}

impl Rupees {
    fn from_paise(paise: i64) -> Result<Self, MoneyError> {
        if paise < 0 {
            return Err(MoneyError::NegativeAmount);
        }

        Ok(Self { paise })
    }

    fn paise(self) -> i64 {
        self.paise
    }
}
```

This type represents non-negative amounts in paise.

It prevents accidental use of arbitrary integers where a monetary amount is expected.

However, a real money model needs more consideration:

- currencies have different subdivisions;
- some systems support negative balances;
- exchange rates introduce additional rules;
- rounding must be explicitly defined;
- arithmetic may overflow;
- financial calculations may require currency-specific precision.

For multi-currency applications, the currency itself should be represented explicitly rather than assumed from the field name.

The purpose of the example is not to provide a complete financial library. It demonstrates how a newtype can establish a domain boundary around a primitive representation.

## 8. Conversions: make them deliberate

Newtypes often need conversions to and from their underlying representations.

For example:

```rust
struct UserId(u64);
```

A caller may need to construct a `UserId` from a database value or retrieve its numeric representation.

Rust provides conversion traits such as:

- `From<T>`;
- `Into<T>`;
- `TryFrom<T>`;
- `TryInto<T>`.

### 8.1 Infallible conversions

If every value of the source type is valid, an infallible conversion may be appropriate.

```rust
struct UserId(u64);

impl From<u64> for UserId {
    fn from(value: u64) -> Self {
        Self(value)
    }
}
```

Usage:

```rust
let id = UserId::from(42);
```

The conversion is valid for every `u64`.

### 8.2 Fallible conversions

Suppose a percentage is represented by a `u8`.

Not every `u8` is a valid percentage.

We can use `TryFrom`:

```rust
use std::convert::TryFrom;

#[derive(Debug)]
struct Percentage(u8);

#[derive(Debug)]
struct InvalidPercentage;

impl TryFrom<u8> for Percentage {
    type Error = InvalidPercentage;

    fn try_from(value: u8) -> Result<Self, Self::Error> {
        if value <= 100 {
            Ok(Self(value))
        } else {
            Err(InvalidPercentage)
        }
    }
}
```

The conversion explicitly communicates that construction can fail.

### 8.3 Do not expose conversions automatically

A newtype exists to preserve a meaningful distinction.

If every API freely converts between the wrapper and its primitive type, the distinction becomes less useful.

For example, consider:

```rust
impl From<UserId> for u64 {
    fn from(id: UserId) -> Self {
        id.0
    }
}
```

This conversion may be reasonable when extracting the underlying database key is a normal operation.

But it should not be added automatically to every newtype.

Ask:

- Is the conversion always valid?
- Does it lose information?
- Does it bypass an invariant?
- Should callers be encouraged to use the raw representation?
- Is an explicit method clearer?

A conversion is part of the public API contract.

## 9. Conversion loss and semantic meaning

Not every conversion preserves the original value.

Consider converting meters into whole kilometers.

```rust
struct Meters(u32);
struct Kilometers(u32);
```

A conversion that divides by 1,000 and discards the remainder loses information.

For example:

```text
1,500 meters -> 1 kilometer
```

The original 500 meters are lost.

If the API exposes this conversion, its behaviour should be documented.

A more explicit method might be:

```rust
impl Meters {
    fn whole_kilometers(self) -> Kilometers {
        Kilometers(self.0 / 1_000)
    }
}
```

The method name communicates that the result contains only whole kilometers.

An alternative could return a fractional quantity or a pair containing the whole and remaining amounts.

The important principle is:

**A conversion should communicate whether it is exact, approximate, or lossy.**

This matters especially when converting:

- floating-point values to integers;
- high-precision quantities to lower-precision quantities;
- one unit to another;
- currencies using exchange rates;
- large integers into smaller integer types.

The type system can distinguish the source and destination types, but the API designer must communicate the conversion's meaning.

## 10. Domain-specific behaviour

A newtype can define its own methods and trait implementations.

This is useful when the wrapped primitive has operations that are inappropriate or incomplete for the domain.

For example:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Percentage(u8);

impl Percentage {
    fn new(value: u8) -> Option<Self> {
        (value <= 100).then_some(Self(value))
    }

    fn is_complete(self) -> bool {
        self.0 == 100
    }
}
```

The method `is_complete` communicates domain meaning.

The caller does not need to write:

```rust
percentage == 100
```

throughout the application.

The type owns the interpretation of its value.

### 10.1 Display formatting

A type can implement `Display` to control how it appears to users.

```rust
use std::fmt;

struct Meters(u32);

impl fmt::Display for Meters {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{} m", self.0)
    }
}
```

Now:

```rust
let distance = Meters(250);

println!("{distance}");
```

produces a domain-specific representation.

This is preferable to scattering unit formatting across the application.

### 10.2 Arithmetic

Newtypes can also define arithmetic behaviour.

For example:

```rust
use std::ops::Add;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Meters(u32);

impl Add for Meters {
    type Output = Meters;

    fn add(self, rhs: Self) -> Self::Output {
        Meters(self.0 + rhs.0)
    }
}
```

Now two meter values can be added:

```rust
let first = Meters(100);
let second = Meters(250);

let total = first + second;
```

The result is also `Meters`.

But this does not mean every arithmetic operation should be implemented.

For example:

- adding meters to seconds should be invalid;
- dividing by time should produce a speed;
- subtracting quantities may need to handle negative results;
- multiplication may produce a different physical dimension.

Domain types should expose mathematically meaningful operations rather than blindly reproducing every operation supported by the underlying primitive.

For financial and measurement types, overflow, rounding, and precision policies should also be explicit.

## 11. Newtypes and the orphan rule

Newtypes also solve an important Rust coherence problem.

Rust has rules governing where traits can be implemented.

One part of those rules is commonly called the orphan rule: you cannot freely implement a foreign trait for a foreign type.

For example, both `Display` and `Vec<T>` are defined outside your crate.

You cannot simply implement `Display` for `Vec<T>` in your application.

But you can define a local wrapper:

```rust
struct UserNames(Vec<String>);
```

Now `UserNames` is a local type.

You can implement `Display` for it:

```rust
use std::fmt;

impl fmt::Display for UserNames {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Users: {}", self.0.len())
    }
}
```

This allows domain-specific behaviour without modifying the original external type.

The newtype acts as an integration boundary around a foreign representation.

This is useful when working with:

- external libraries;
- collections;
- third-party domain types;
- types that need custom formatting or behaviour;
- APIs whose original types cannot be changed.

## 12. Newtypes versus ordinary structs

A newtype is often a tuple struct containing one field:

```rust
struct UserId(u64);
```

But a domain concept may need multiple fields:

```rust
struct User {
    id: UserId,
    name: String,
}
```

These are different design choices.

A newtype is useful when a single existing representation needs a distinct meaning or contract.

An ordinary struct is appropriate when the concept naturally consists of multiple pieces of data.

For example:

```rust
struct Coordinates {
    latitude: f64,
    longitude: f64,
}
```

There is no need to wrap an existing type just to make every concept look like a newtype.

Likewise, a type alias may be enough when the goal is readability rather than type-level separation.

The design should follow the domain.

## 13. Common mistakes

### Mistake 1: Using type aliases when type separation is required

```rust
type UserId = u64;
type OrderId = u64;
```

These aliases do not prevent accidental interchange.

Use distinct newtypes when the compiler should enforce the difference.

### Mistake 2: Exposing tuple fields publicly

```rust
struct Percentage(pub u8);
```

This allows callers to bypass validation.

Keep fields private when the type must maintain an invariant.

### Mistake 3: Assuming a newtype is automatically valid

Wrapping a primitive does not automatically make its value meaningful.

A `Percentage(200)` is still possible if construction is unrestricted.

Validation must be implemented.

### Mistake 4: Adding every conversion trait

A newtype should preserve a domain distinction.

Excessive automatic conversions can erase that distinction and make APIs easier to misuse.

### Mistake 5: Reimplementing primitive behaviour without considering the domain

A measurement type should not automatically support every operation that its underlying number supports.

Arithmetic should preserve meaningful units and constraints.

### Mistake 6: Creating wrappers for meaningless distinctions

Not every local variable needs a separate type.

Newtypes are most useful when a distinction affects correctness, domain meaning, API clarity, or invariants.

### Mistake 7: Ignoring external construction paths

Deserialization, database mapping, FFI boundaries, and other conversion paths can bypass assumptions made by a constructor.

Ensure that every path into a validated type respects its invariant.

## 14. Exercises

### Exercise 1 — Create `UserId` and `OrderId`

Define two distinct newtypes using `u64` as their internal representation.

Write separate functions for retrieving users and orders.

Attempt to pass an `OrderId` to the user retrieval function.

Explain why the compiler rejects it and why type aliases would not provide the same guarantee.

### Exercise 2 — Add Celsius and Fahrenheit conversions

Create:

```rust
struct Celsius(f64);
struct Fahrenheit(f64);
```

Implement explicit conversion methods.

Use the conversion formulas:

\[
F = \frac{9}{5}C + 32
\]

\[
C = \frac{5}{9}(F - 32)
\]

Test conversions at several values, including freezing and boiling points of water.

Explain whether floating-point rounding affects the results and how the API communicates the units.

### Exercise 3 — Reject negative money in a constructor

Create a monetary type represented using integer minor units.

Write a constructor that rejects negative values.

Consider:

- why integer minor units may be preferable to `f64`;
- how to prevent callers from bypassing validation;
- how overflow should be handled;
- whether negative balances should be allowed in your chosen domain.

### Exercise 4 — Compare newtypes and plain structs

Create two representations of a distance:

1. a newtype around an integer;
2. an ordinary struct containing a value and a unit field.

Compare their APIs.

Discuss:

- compile-time guarantees;
- runtime flexibility;
- memory representation;
- validation;
- how easily new units can be introduced.

Explain which representation is appropriate for a system with a fixed set of units and which may be useful when units are selected dynamically.

### Exercise 5 — Document conversion loss

Create a conversion from meters to whole kilometers.

Document what happens to the remaining meters.

Then design another conversion that preserves the remainder.

Explain why the method names and return types should communicate the difference.

## Chapter summary

Newtypes wrap existing representations in distinct Rust types.

They allow the compiler to distinguish values that might otherwise share the same primitive type.

This is useful for identifiers, units of measurement, monetary values, percentages, and other domain-specific concepts.

A validated newtype can enforce invariants through private fields and controlled constructors.

Conversion traits such as `From` and `TryFrom` can express how values enter or leave the wrapper, but conversions should be deliberate. Lossy conversions should communicate their behaviour clearly.

Newtypes can also implement domain-specific formatting, arithmetic, and traits. They provide a local wrapper around external types when custom behaviour is needed.

The central principle is:

**Use newtypes when two values may share the same representation but must not be treated as the same concept.**

They make domain meaning part of the type system rather than leaving it entirely to naming conventions and programmer discipline.

### Connection to the next chapter

Newtypes introduce distinct types around existing representations.

Chapter 51, *Phantom Types*, takes this further.

It explores how Rust can encode relationships such as units, lifecycle states, and ownership information in generic parameters even when those parameters do not correspond to stored runtime values.