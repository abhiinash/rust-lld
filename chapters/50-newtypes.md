# Chapter 50

# Newtypes and Domain-Specific Types

## Learning objectives
- wrap primitives with domain meaning;
- prevent unit and identity confusion;
- implement checked constructors;
- expose only needed conversions;
- use newtypes for compile-time API clarity.

## The meter that was accidentally a byte

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Meters(u32);
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Seconds(u32);

struct Speed;
impl Speed {
    fn meters_per_second(meters: Meters, seconds: Seconds) -> f64 { meters.0 as f64 / seconds.0 as f64 }
}

fn main() { println!("{}", Speed::meters_per_second(Meters(100), Seconds(10))); }
```

The wrapper prevents passing a raw `u32` of the wrong unit.

## Validated newtypes

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Percentage(u8);
impl Percentage {
    fn new(value: u8) -> Option<Self> { (value <= 100).then_some(Self(value)) }
}
```

## Trade-offs

- Newtypes add constructors and conversion code.
- They prevent accidental use of primitives.
- Public tuple fields may preserve invalid values.
- Display and arithmetic implementations can clarify behavior.

## Exercises
1. Create `UserId` and `OrderId` types.
2. Add Celsius and Fahrenheit conversions.
3. Reject negative money in a constructor.
4. Compare newtypes and plain structs.
5. Document conversion loss.

## Chapter summary

Newtypes give domain meaning to primitive representations and can enforce validity. They are small Rust-specific design tools, not a pattern that is required for every value.
