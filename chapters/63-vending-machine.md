# Chapter 63

# Case Study: Vending Machine

## Learning objectives
- model the vending machine as a state machine;
- use type-state for required transitions;
- implement inventory and change invariants;
- handle cancellation and dispensing failure;
- test every transition.

## Requirements

The machine accepts money, allows selection, vends an item, and returns change. It cannot dispense without sufficient credit or inventory.

```rust
use std::marker::PhantomData;

struct Idle; struct HasCredit;
struct VendingMachine<S> { credit_cents: u64, inventory: u32, state: PhantomData<S> }

impl VendingMachine<Idle> {
    fn insert(mut self, cents: u64) -> VendingMachine<HasCredit> {
        VendingMachine { credit_cents: cents, inventory: self.inventory, state: PhantomData }
    }
}

impl VendingMachine<HasCredit> {
    fn select(mut self) -> Result<(VendingMachine<Idle>, u64), &'static str> {
        if self.inventory == 0 { return Err("out of stock"); }
        self.inventory -= 1;
        Ok((VendingMachine { credit_cents: 0, inventory: self.inventory, state: PhantomData }, 0))
    }
}
```

Runtime inventory also needs checked values loaded from a database or sensor.

## Alternatives

An enum state machine is simpler for serialized and externally observed state. Type-state prevents compile-time misuse but cannot prevent inventory changing at runtime.

## Tests

Test idle insertion, insufficient credit, stock exhaustion, canceled purchase, and exact change.

## Summary

This project combines State and type-state. Type-state prevents protocol errors; runtime checks preserve inventory and monetary invariants.
