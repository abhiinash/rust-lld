# Chapter 38

# Hexagonal Architecture and Ports/Adapters

## Learning objectives
- place domain policies inside application boundaries;
- define ports as capabilities;
- adapt HTTP, database, and external APIs inward;
- keep infrastructure types out of domain modules;
- test the application with in-memory adapters.

## The application with a database in every function

Hexagonal architecture organizes code around use cases and ports. A payment application depends on `PaymentGateway` and `Ledger` traits, not concrete SDK types.

```rust
#[derive(Clone, Debug)]
struct Payment { id: u64, cents: u64 }

trait Ledger { fn record(&mut self, payment: &Payment) -> Result<(), &'static str>; }
trait Gateway { fn capture(&self, payment: &Payment) -> Result<(), &'static str>; }

struct PaymentApplication<L,G> { ledger: L, gateway: G }

impl<L: Ledger,G: Gateway> PaymentApplication<L,G> {
    fn pay(&mut self, payment: Payment) -> Result<(), &'static str> {
        self.gateway.capture(&payment)?;
        self.ledger.record(&payment)
    }
}
```

The application is independent of HTTP and SQL implementations.

## Adapter ownership

An adapter implements a port and translates external types:

```rust
struct MemoryLedger(std::collections::VecDeque<Payment>);
impl Ledger for MemoryLedger {
    fn record(&mut self, payment: &Payment) -> Result<(), &'static str> { self.0.push_back(payment.clone()); Ok(()) }
}

struct ApprovedGateway;
impl Gateway for ApprovedGateway { fn capture(&self, _: &Payment) -> Result<(), &'static str> { Ok(()) } }
```

The adapter owns SDK concerns and error translation.

## Direction

```mermaid
flowchart LR
  HTTP --> App
  CLI --> App
  App --> Port[Domain ports]
  Port --> DB[Database adapter]
  Port --> Gateway[Payment adapter]
```

The arrow from infrastructure into use cases is represented by the interface implementation, while domain code remains independent.

## Exercises
1. Adapt an HTTP weather API to a domain port.
2. Test the application with memory adapters.
3. Map provider errors to application errors.
4. Separate input parsing from use-case logic.
5. Explain when ports become wrapper overload.

## Chapter summary

Hexagonal architecture protects use cases behind ports and adapters. It is a dependency-direction technique, not a folder ritual. It costs interface and adapter code but reduces infrastructure coupling.
