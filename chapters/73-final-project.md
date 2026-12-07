# Chapter 73

# Final Project: Designing a System from Requirements

## Learning objectives
- turn prose requirements into invariants;
- identify responsibilities and ownership;
- compare architectures before selecting patterns;
- implement a coherent Rust design;
- test, refactor, and document extension points.

## Assignment

Design a **Courier Operations Platform**. Customers create shipments, the system assigns couriers, couriers update delivery state, billing produces invoices, and operators inspect service incidents.

## 1. Gather requirements

The system must reject invalid addresses, prevent one courier from exceeding capacity, preserve shipment status history, charge completed deliveries, and retain at least one operator-readable audit trail.

## 2. Domain entities

- `ShipmentId`, `Address`, `Weight`, `ShipmentState`;
- `CourierId` and capacity;
- `DeliveryEvent` as immutable history;
- `Invoice` and `Money`.

Use newtypes for identity and unit values. Use private constructors for address and weight validation.

## 3. Invariants

- A shipment has one terminal state.
- A courier never receives more than capacity.
- Paid billing corresponds to completed shipment events.
- External events cannot create two delivery records.

## 4. Architecture alternatives

A single module and database repository is sufficient for a prototype. Hexagonal architecture separates shipment policy from PostgreSQL and provider adapters. Actor-based dispatch centralizes courier state but may be unnecessary outside a real-time service.

## 5. Interfaces

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
enum ShipmentState { Created, Assigned, Delivered, Canceled }

trait ShipmentRepository { fn save(&mut self, id: u64, state: ShipmentState) -> Result<(), &'static str>; }

trait RoutePlanner { fn assign(&self, shipment_id: u64) -> Result<u64, &'static str>; }

struct CourierService<R,P> { repository: R, planner: P }

impl<R: ShipmentRepository, P: RoutePlanner> CourierService<R,P> {
    fn assign(&mut self, shipment_id: u64) -> Result<u64, &'static str> {
        let courier = self.planner.assign(shipment_id)?;
        self.repository.save(shipment_id, ShipmentState::Assigned)?;
        Ok(courier)
    }
}
```

## 6. Error handling

Map address parsing, repository outage, assignment conflict, and invalid transition separately. Public API methods return domain error enums rather than SQL or HTTP types.

## 7. Implementation plan

1. Define domain types and invariants.
2. Build pure shipment-state transitions.
3. Implement in-memory repositories.
4. Add route planner and notification adapters.
5. Add a unit of work and outbox.
6. Publish event contracts.
7. Add bounded worker queues.

## 8. Test plan

- invalid addresses;
- courier capacity;
- duplicate assignment event;
- delivery after cancellation;
- repository failure;
- notification retry;
- concurrent assignment.

## 9. Refactoring

Remove abstraction if the route planner has one implementation. Split mediator/workflow code if order-specific policy outgrows the service. Replace trait objects with generics if implementations are compile-time known.

## 10. Future extension

Add electric-vehicle routing as a Strategy. Add audit observers. Use a plugin only for independent provider implementations. Add actor or message components only when concurrency or service isolation requires ownership boundaries.

## Chapter summary

The complete design begins with requirements and invariants, not pattern names. Appropriate patterns are selected for extensibility, state, resources, and change axes. Rust idioms use enums, newtypes, trait boundaries, ownership, bounded channels, and explicit transactions to make those decisions visible.

## Conclusion

Software design patterns are reusable answers to recurring design pressure. Rust supplies traits, enums, ownership, smart pointers, generics, type-state, iterators, and concurrency primitives that often make traditional class hierarchies unnecessary. The goal is not to recognize every pattern; it is to identify a problem, express a responsibility, choose the simplest stable boundary, and justify the resulting complexity.
