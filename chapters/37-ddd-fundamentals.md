# Chapter 37

# Domain-Driven Design Fundamentals

## Learning objectives
- distinguish entities, value objects, aggregates, and services;
- name domain concepts in shared language;
- enforce aggregate invariants;
- define bounded contexts;
- avoid treating DDD as a folder layout.

## The order with a meaningful boundary

An order ID identifies the same order across time; a delivery address is a value without identity. Price and quantity are domain values with rules.

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct OrderId(u64);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Money(u64);

#[derive(Debug, Clone, PartialEq, Eq)]
struct OrderLine { sku: String, quantity: u32, unit_price: Money }

#[derive(Debug, Clone)]
struct Order { id: OrderId, lines: Vec<OrderLine>, paid: bool }

impl Order {
    fn total(&self) -> Money { Money(self.lines.iter().map(|line| line.quantity as u64 * line.unit_price.0).sum()) }
}
```

A value object is compared by value. An entity is compared by identity. An aggregate protects invariants and defines change boundaries.

## Aggregate operations

```rust
#[derive(Debug)]
enum OrderError { EmptyOrder, AlreadyPaid }

impl Order {
    fn pay(&mut self) -> Result<(), OrderError> {
        if self.lines.is_empty() { Err(OrderError::EmptyOrder) } else if self.paid { Err(OrderError::AlreadyPaid) } else { self.paid = true; Ok(()) }
    }
}
```

External objects should change the aggregate through one operation rather than mutating fields.

## Bounded contexts

A `Customer` in billing differs from a `Customer` in marketing. Separate context-specific types prevent one global model from forcing unrelated meanings.

## Exercises
1. Identify entities and values in a library system.
2. Create a banking aggregate invariant.
3. Name a bounded context for shipping.
4. Separate parsing from domain construction.
5. Define a domain error enum.

## Chapter summary

DDD provides vocabulary for domain identity, invariants, context, and language. Rust types, private fields, constructors, and enums make these boundaries executable. DDD is more than modules or names.
