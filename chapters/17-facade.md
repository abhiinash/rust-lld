# Chapter 17

# Facade: Designing a Useful System Boundary

## Learning objectives
- identify low-level subsystems that callers should not coordinate;
- design a task-oriented facade;
- preserve domain validation and error mapping;
- avoid facade methods that merely forward a subsystem;
- expose stable operations while hiding subsystem choreography.

## The checkout that coordinates too much

A checkout action validates inventory, charges a payment provider, creates an order, publishes an event, and sends a receipt. Controllers repeat the sequence and map subsystem errors inconsistently.

```rust
#[derive(Debug)]
enum CheckoutError { Inventory, Payment, Persistence }

trait Inventory { fn reserve(&mut self, sku: &str) -> Result<(), CheckoutError>; }
trait Payments { fn charge(&mut self, cents: u64) -> Result<(), CheckoutError>; }
trait Orders { fn create(&mut self, sku: &str) -> Result<u64, CheckoutError>; }

struct Checkout<I,P,O> { inventory: I, payments: P, orders: O }

impl<I: Inventory,P: Payments,O: Orders> Checkout<I,P,O> {
    fn complete(&mut self, sku: &str, cents: u64) -> Result<u64, CheckoutError> {
        self.inventory.reserve(sku)?;
        self.payments.charge(cents)?;
        self.orders.create(sku)
    }
}
```

The facade's operation is meaningful to callers: complete checkout. Internal sequencing remains owned by the application service.

## A facade is not a bag of methods

A facade should expose task-oriented operations, not all operations from every subsystem:

```rust
trait AccountFacade {
    fn open_account(&mut self, owner: &str) -> Result<u64, &'static str>;
    fn close_account(&mut self, id: u64) -> Result<(), &'static str>;
}
```

This interface helps callers but does not eliminate domain model responsibilities. It should not become a pass-through to every repository method.

## Partial failure

A facade that coordinates external actions must define compensation or a recoverable state:

```rust
fn reserve_then_charge<R: FnMut(), C: FnMut()>(mut reserve: R, mut charge: C) {
    reserve();
    charge();
}
```

Real distributed systems need events, sagas, idempotency, or explicit pending states. A facade cannot promise atomicity across independent I/O providers.

## Module facades

A Rust module can provide a public function as a local facade:

```rust
pub fn publish_document(document: &str) -> Result<u64, &'static str> {
    validate(document)?;
    let id = store(document)?;
    notify(id);
    Ok(id)
}

fn validate(_: &str) -> Result<(), &'static str> { Ok(()) }
fn store(_: &str) -> Result<u64, &'static str> { Ok(42) }
fn notify(_: u64) {}
```

The public module API hides private subsystem functions while the internal modules remain independently testable.

## Common mistakes

- Facade methods that expose every subsystem parameter.
- A new class around already-coordinated domain objects.
- Hiding partial failures as a simple `Ok`.
- Calling it a facade only because it is in a top-level module.
- Keeping a facade responsible for parsing, policy, persistence, and presentation.

## Exercises

1. Build a video-transcoding facade over validate, encode, store, and notify.
2. Define failure states for checkout partial completion.
3. Compare a module function facade and a service struct.
4. Identify low-level methods that should remain private.
5. Test that external subsystem ordering is enforced once.

## Chapter summary

Facade reduces coordination costs at a meaningful system boundary. It should express complete use cases while hiding subsystem choreography. It does not replace domain rules or make distributed operations atomic.
