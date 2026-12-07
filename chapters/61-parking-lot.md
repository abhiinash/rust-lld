# Chapter 61

# Case Study: Parking Lot Management

## Learning objectives
- gather capacity, ticket, and billing requirements;
- model spot types and occupancy invariants;
- select state and strategy patterns appropriately;
- implement a working parking lot core;
- test allocation, release, and pricing.

## Requirements

The system allocates a parking spot to a vehicle, issues a ticket, tracks entry time, and calculates exit fee. A spot cannot belong to two vehicles. The lot supports compact and large vehicles; a price policy differs by hour and vehicle size.

## Domain entities

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum SpotSize { Compact, Large }
#[derive(Debug, Clone, PartialEq, Eq)]
struct Ticket { id: u64, spot: u32, entry_minute: u64 }

#[derive(Debug)]
struct Spot { id: u32, size: SpotSize, occupied_by: Option<String> }
```

## State machine and allocation

```rust
#[derive(Debug)]
struct ParkingLot { spots: Vec<Spot>, next_ticket: u64 }

impl ParkingLot {
    fn enter(&mut self, plate: &str, size: SpotSize, minute: u64) -> Result<Ticket, &'static str> {
        let spot = self.spots.iter_mut().find(|spot| spot.size == size && spot.occupied_by.is_none()).ok_or("lot full")?;
        spot.occupied_by = Some(plate.to_owned());
        self.next_ticket += 1;
        Ok(Ticket { id: self.next_ticket, spot: spot.id, entry_minute: minute })
    }

    fn exit(&mut self, ticket: &Ticket, exit_minute: u64) -> Result<u64, &'static str> {
        let spot = self.spots.iter_mut().find(|spot| spot.id == ticket.spot).ok_or("invalid spot")?;
        if spot.occupied_by.is_none() { return Err("ticket already used"); }
        spot.occupied_by = None;
        Ok((exit_minute - ticket.entry_minute).div_ceil(60) * 500)
    }
}
```

The Spot invariant is represented by `occupied_by: Option<String>` and allocation within the same mutating operation.

## Strategy

Pricing is a strategy selected by policy:

```rust
trait Pricing { fn fee(&self, hours: u64, size: SpotSize) -> u64; }
struct StandardPricing;
impl Pricing for StandardPricing { fn fee(&self, hours: u64, size: SpotSize) -> u64 { hours * if size == SpotSize::Large { 800 } else { 500 } } }
```

## Alternatives

A database-backed lot should isolate persistence behind a repository. A simulation can keep in-memory spots. Type-state could represent issued versus exited tickets, but runtime serialization and database reloads may make a simple enum or ticket status clearer.

## Tests

Test no spot, spot release, double exit, compact/large allocation, and fee calculation.

## Summary

This project combines domain invariants, state, and strategy. Composition is preferred to an inheritance hierarchy of spot or vehicle classes.
