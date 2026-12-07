# Chapter 28

# Strategy: Selecting a Rule Independently

## Learning objectives
- identify interchangeable algorithms behind one operation;
- implement strategies with traits, closures, and enums;
- select strategies at construction or runtime;
- avoid Strategy for permanent behavior;
- test strategy families independently.

## The shipping fee with several rules

A checkout fee depends on delivery mode, promotions, and service provider policy. The caller should request a fee without knowing all formulas.

```rust
#[derive(Clone, Copy)]
struct Shipment { distance_km: u32, weight_kg: u32 }

trait ShippingStrategy { fn fee(&self, shipment: Shipment) -> u64; }

struct Standard;
impl ShippingStrategy for Standard { fn fee(&self, shipment: Shipment) -> u64 { 500 + shipment.distance_km as u64 * 10 } }

struct FlatRate;
impl ShippingStrategy for FlatRate { fn fee(&self, _: Shipment) -> u64 { 1_200 } }

fn checkout<S: ShippingStrategy>(shipment: Shipment, strategy: &S) -> u64 { strategy.fee(shipment) }

fn main() { assert_eq!(checkout(Shipment { distance_km: 4, weight_kg: 2 }, &FlatRate), 1_200); }
```

The strategy is selected outside the fee operation. The caller does not need to know formula details.

## Closure strategy

```rust
fn fee<F>(shipment: Shipment, strategy: F) -> u64
where F: Fn(Shipment) -> u64,
{ strategy(shipment) }

fn main() { assert_eq!(fee(Shipment { distance_km: 1, weight_kg: 1 }, |s| s.distance_km as u64 * 10), 10); }
```

Closures are compact for stateless rules. Traits are clearer for stateful and configurable strategies.

## Enum strategy

```rust
#[derive(Clone, Copy)]
enum ShippingMode { Standard, FlatRate }

impl ShippingMode {
    fn fee(&self, shipment: Shipment) -> u64 {
        match self { Self::Standard => 500 + shipment.distance_km as u64 * 10, Self::FlatRate => 1_200 }
    }
}
```

Use enums when variants are closed and every caller should handle every variant.

## Java comparison

Java often creates separate strategy classes behind an interface. Rust may use traits, closures, or enums. The choice is based on type stability and state, not class equivalence.

## Exercises
1. Add promotion and express strategies.
2. Compare trait and closure APIs.
3. Define an invalid-strategy result.
4. Test each strategy independently.
5. Explain when a match is simpler.

## Chapter summary

Strategy separates interchangeable rules from the operation that invokes them. Rust traits, closures, and enums all represent strategies. Select by state, type stability, extension, and testing needs.
