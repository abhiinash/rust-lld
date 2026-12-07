# Chapter 65

# Case Study: E-Commerce Order Processing

## Learning objectives
- define order and fulfillment states;
- separate payment, inventory, shipment, and notification capabilities;
- use events for integration without hidden atomicity;
- implement a saga-like coordination flow;
- test compensation and duplicate events.

## Domain workflow

An order moves through created, payment pending, confirmed, shipped, and canceled states.

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
enum OrderState { Created, Paid, Shipped, Canceled }

#[derive(Debug, Clone, PartialEq, Eq)]
struct Order { id: u64, state: OrderState }

impl Order {
    fn pay(mut self) -> Result<Self, &'static str> { if self.state == OrderState::Created { self.state = OrderState::Paid; Ok(self) } else { Err("invalid transition") } }
}
```

## Components

- inventory reserves stock;
- payment captures funds;
- shipment creates a label;
- notifications emit events;
- an orchestrator records workflow state.

## Failure model

Payment failure cancels or restores reservation. Shipment failure retains an order-level pending state. Every integration result should be idempotent.

## Tests

Test paid shipment, payment failure, duplicate payment event, inventory rollback, and notification retry.

## Summary

This project uses State, strategy, observer/event, and a unit-of-work or orchestrator. It should not claim distributed transaction atomicity.
