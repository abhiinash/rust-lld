# Chapter 36

# Repository and Unit of Work Patterns

## Learning objectives
- isolate domain code from persistence;
- implement collection-like repositories;
- coordinate atomic operations with unit of work;
- separate read models and write models;
- define rollback and transaction boundaries.

## The order service that opens SQL everywhere

Domain operations should load and save aggregates, not concatenate SQL.

```rust
#[derive(Debug, Clone)]
struct Order { id: u64, paid: bool }

trait OrderRepository { fn find(&mut self, id: u64) -> Option<Order>; fn save(&mut self, order: &Order) -> Result<(), &'static str>; }

struct MemoryOrders(std::collections::HashMap<u64, Order>);
impl OrderRepository for MemoryOrders {
    fn find(&mut self, id: u64) -> Option<Order> { self.0.get(&id).cloned() }
    fn save(&mut self, order: &Order) -> Result<(), &'static str> { self.0.insert(order.id, order.clone()); Ok(()) }
}

fn pay<R: OrderRepository>(repo: &mut R, id: u64) -> Result<(), &'static str> {
    let mut order = repo.find(id).ok_or("order missing")?;
    order.paid = true;
    repo.save(&order)
}
```

A repository owns collection semantics; it should not expose SQL row details.

## Unit of work

A unit of work records multiple changes and commits them once:

```rust
struct UnitOfWork { dirty: std::collections::HashMap<u64, Order>, committed: bool }

impl UnitOfWork {
    fn register_dirty(&mut self, order: Order) { self.dirty.insert(order.id, order); }
    fn commit(&mut self) -> Result<(), &'static str> { self.committed = true; Ok(()) }
}
```

A real implementation must hold a transaction or durable outbox. It should not claim atomicity across separate database connections.

## Trade-offs

- Repositories improve testability and domain boundaries.
- Unit of work can hide transaction scope.
- Simple applications use direct query functions.
- Repositories may become generic CRUD wrappers with no domain value.

## Exercises
1. Add `find_by_customer` behavior.
2. Implement rollback for dirty in-memory objects.
3. Compare repository and direct SQL APIs.
4. Add an outbox record to unit of work.
5. Test duplicate save behavior.

## Chapter summary

Repositories isolate persistence, and unit of work coordinates changes over a scope. Both cost complexity. Add them when domain and transaction boundaries justify explicit abstractions.
