# Chapter 32

# Event-Driven Architecture

## Learning objectives
- distinguish commands, events, and queries;
- define in-memory and durable event delivery;
- preserve event schemas and ordering;
- handle retry and at-least-once delivery;
- avoid event buses as hidden dependencies.

## The order that triggers unrelated work

Completing an order should update inventory, invoice, and notification systems. Direct calls make order completion wait for unrelated work and force the order service to know every subsystem.

```rust
#[derive(Clone, Debug)]
struct OrderCompleted { order_id: u64, total_cents: u64 }

trait OrderEvents { fn published(&self, event: &OrderCompleted); }

struct EventBus;
impl OrderEvents for EventBus {
    fn published(&self, event: &OrderCompleted) { println!("event {:?}", event); }
}

struct OrderService<E> { events: E }
impl<E: OrderEvents> OrderService<E> {
    fn complete(&self, order_id: u64, total_cents: u64) {
        self.events.published(&OrderCompleted { order_id, total_cents });
    }
}

fn main() { OrderService { events: EventBus }.complete(7, 4_995); }
```

This is a useful domain event but not durable integration. Document that distinction.

## Event contract

```rust
#[derive(Debug, Clone)]
struct InvoiceRequestedV1 { order_id: u64 }
```

Events should contain enough information for consumers, use stable names, include event IDs and versions, and avoid exposing mutable domain objects.

## Delivery guarantees

- At most once: possible loss.
- At least once: possible duplicate.
- Exactly once: usually requires deduplication and protocol-specific atomicity.
- Ordered delivery: ordering scope must be documented.

## Idempotency

Consumers must handle repeated events:

```rust
fn handle_invoice(event: &InvoiceRequestedV1, seen: &mut std::collections::HashSet<u64>) {
    if seen.insert(event.order_id) { println!("create invoice {}", event.order_id); }
}
```

## Exercises
1. Define an `OrderPlaced` event and two subscribers.
2. Add event ID and version fields.
3. Implement at-least-once duplicate handling.
4. Compare event bus and channel delivery.
5. Explain ordering per customer versus global ordering.

## Chapter summary

Event-driven architecture distributes domain or integration facts after a state change. Events differ from commands and require explicit delivery, ordering, schema, and idempotency guarantees.
