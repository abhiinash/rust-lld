# Chapter 38

# Hexagonal Architecture and Ports/Adapters

## Learning objectives

By the end of this chapter, you should be able to:

- explain the purpose of Hexagonal Architecture;
- distinguish the application core from its external infrastructure;
- understand ports as capabilities and contracts;
- distinguish inbound ports from outbound ports;
- implement adapters for HTTP, databases, and external APIs;
- understand dependency direction and dependency inversion;
- keep infrastructure-specific types outside domain and application modules;
- test application behaviour using in-memory adapters;
- recognise when abstraction introduces unnecessary complexity.

---

## 1. The application with a database in every function

Imagine a payment application.

A user submits a payment request. The application validates it, contacts a payment provider, records the transaction, and returns a response.

A straightforward implementation might look like this:

```text
HTTP Handler
    |
    v
Payment Function
    |
    +----> PostgreSQL
    |
    +----> Payment Provider SDK
    |
    +----> Logging Library
```

The payment function directly knows how to communicate with PostgreSQL, how to construct provider SDK requests, and how to interpret provider-specific responses.

This may be acceptable for a small program, but it creates a dependency problem as the application grows.

Consider what happens when:

- PostgreSQL is replaced with another database.
- The payment provider changes its SDK.
- The application needs a command-line interface.
- A background worker must process payments.
- Tests need to execute payment logic without contacting a real provider.

If the application logic is tightly coupled to these technologies, each change can affect the central business behaviour.

We want the application to express what it needs without depending on how those capabilities are implemented.

This is the motivation behind **Hexagonal Architecture**, also known as **Ports and Adapters Architecture**.

It was introduced by Alistair Cockburn as an approach to isolating an application's core from its external surroundings.

The central idea is:

**The application should define the capabilities it needs, while external components provide implementations of those capabilities.**

Instead of making business logic depend on a database or payment SDK, we make it depend on interfaces that describe the required behaviour.

---

## 2. Understanding the hexagon

The name comes from a diagrammatic convention.

The application is drawn as a hexagon, with ports around its boundary and adapters outside it.

```text
             HTTP Adapter
                  |
                  v
          +---------------+
          |               |
CLI ----> |  Application  | ----> Payment Adapter
          |      Core     |
          |               |
          +---------------+
                  ^
                  |
             Test Adapter
```

The hexagon itself does not represent a specific number of components, layers, or modules.

It simply represents the application boundary.

The important parts are:

- **Application core:** the application logic and domain rules.
- **Ports:** the contracts through which the application communicates with the outside world.
- **Adapters:** external implementations that translate between those contracts and specific technologies or interfaces.

For example:

- An HTTP handler can adapt an incoming HTTP request into an application operation.
- A CLI command can invoke the same application operation.
- A PostgreSQL adapter can implement a persistence port.
- A payment-provider adapter can implement a payment gateway port.
- An in-memory adapter can implement the same port for testing.

The application core does not need to know which adapter is being used.

### Why a hexagon?

A hexagon is simply a visual metaphor for the application's boundary.

It does not mean that an application must have six ports or six adapters.

A small application may have two ports. A large application may have dozens.

The architecture is defined by the dependency relationships, not the number of sides in the diagram.

---

## 3. What is a port?

A port describes a capability or interaction that the application exposes or requires.

It defines a contract without committing to a particular implementation.

Consider a payment application.

It needs two capabilities:

1. Capture a payment.
2. Record a payment in a ledger.

We can represent these capabilities with Rust traits:

```rust
#[derive(Clone, Debug)]
struct Payment {
    id: u64,
    cents: u64,
}

trait Ledger {
    fn record(&mut self, payment: &Payment) -> Result<(), String>;
}

trait Gateway {
    fn capture(&self, payment: &Payment) -> Result<(), String>;
}
```

These traits do not describe PostgreSQL, an HTTP API, or a particular payment provider.

They describe what the application needs.

A `Ledger` must be capable of recording a payment. A `Gateway` must be capable of capturing one.

The application can depend on these contracts without knowing how they are fulfilled.

### Ports describe behaviour, not technology

Compare these two interfaces:

```rust
trait PostgresPaymentRepository {
    fn insert_into_postgres(
        &mut self,
        payment: &Payment,
    ) -> Result<(), String>;
}
```

```rust
trait Ledger {
    fn record(
        &mut self,
        payment: &Payment,
    ) -> Result<(), String>;
}
```

The first interface exposes an implementation detail: PostgreSQL.

The second describes a capability from the application's perspective.

This distinction matters because the application should not need to know which storage technology provides the capability.

A port should express the needs or responsibilities of the application, not the details of the adapter.

This does not mean technology-specific interfaces are always wrong. Infrastructure modules can expose them internally. The important boundary is that the application core should not depend on them.

---

## 4. Inbound and outbound ports

Ports are commonly divided into two categories.

### 4.1 Inbound ports: driving the application

An inbound port describes an operation that an external actor can invoke.

Examples:

- Create an order.
- Register a customer.
- Process a payment.
- Generate a report.
- Cancel a reservation.

These operations represent application use cases.

An HTTP handler, CLI command, or message consumer can act as an adapter for an inbound port.

Consider:

```rust
struct PaymentRequest {
    payment_id: u64,
    cents: u64,
}

trait PaymentUseCase {
    fn pay(&mut self, request: PaymentRequest) -> Result<(), String>;
}
```

The port describes an operation available to external actors.

Different adapters can invoke it:

```text
HTTP Request ----+
                 |
CLI Command -----+----> PaymentUseCase
                 |
Message Consumer-+
```

The application does not need separate payment logic for HTTP, CLI, and message processing.

Each adapter translates its incoming representation into the application's expected request.

These are sometimes called *driving* or *primary* adapters because they initiate interactions with the application.

### 4.2 Outbound ports: driven capabilities

An outbound port describes a capability the application requires from an external component.

Examples:

- Store a payment.
- Capture money through a payment provider.
- Retrieve exchange rates.
- Send an email.
- Read the current time.
- Publish an event.

The application invokes the port, and an external adapter provides its implementation.

For example:

```rust
trait PaymentGateway {
    fn capture(
        &self,
        payment: &Payment,
    ) -> Result<(), PaymentError>;
}

trait PaymentRepository {
    fn save(
        &mut self,
        payment: &Payment,
    ) -> Result<(), RepositoryError>;
}
```

The application depends on these traits. Infrastructure implements them.

These are sometimes called *driven* or *secondary* ports because the application uses them to interact with external capabilities.

### The complete relationship

```text
                DRIVING ADAPTERS
              HTTP / CLI / Messages
                       |
                       v
                INBOUND PORTS
                       |
                       v
             +-------------------+
             |                   |
             |  APPLICATION CORE |
             |                   |
             +-------------------+
                       |
                       v
                OUTBOUND PORTS
                       |
          +------------+------------+
          |            |            |
          v            v            v
      Database     Payment API    Email API
      Adapter       Adapter       Adapter
```

The distinction is about the direction of interaction:

- Inbound ports let external actors invoke application behaviour.
- Outbound ports let application behaviour request external capabilities.

Both are part of the architecture's boundary.

---

## 5. The application core

The application core contains the logic that should remain independent of external technologies.

It is useful to distinguish two related responsibilities.

### Domain model

The domain model represents business concepts and rules.

For example:

- An order cannot be paid twice.
- An account cannot be withdrawn from beyond its available balance.
- A payment must have a valid amount.
- A reservation cannot be confirmed after expiry.

Chapter 37 introduced entities, value objects, aggregates, and domain services as ways to express these rules.

### Application layer

The application layer coordinates use cases.

It determines which domain operations need to happen and which external capabilities are required.

For example, a payment use case might:

1. Receive a payment request.
2. Validate or construct the domain payment.
3. Request payment capture.
4. Record the resulting payment.
5. Return an application result.

The application layer coordinates the workflow, while the domain model protects business invariants.

A simplified structure:

```text
Application Core
 |
 +-- Domain Model
 |     |
 |     +-- Payment
 |     +-- Payment Rules
 |     +-- Domain Errors
 |
 +-- Application Use Cases
       |
       +-- Pay Payment
       +-- Refund Payment
       +-- Query Payment
```

The application core should not depend on concrete HTTP frameworks, database clients, or provider SDKs.

It can still depend on standard Rust types and application-owned traits.

---

## 6. Implementing the payment application

Let's develop the original payment example.

The application needs a payment gateway and a ledger.

We begin with the domain type and the ports.

```rust
#[derive(Clone, Debug)]
struct Payment {
    id: u64,
    cents: u64,
}

#[derive(Debug)]
enum PaymentError {
    InvalidAmount,
    CaptureFailed,
    LedgerFailed,
}

trait Ledger {
    fn record(
        &mut self,
        payment: &Payment,
    ) -> Result<(), PaymentError>;
}

trait Gateway {
    fn capture(
        &self,
        payment: &Payment,
    ) -> Result<(), PaymentError>;
}
```

The traits express capabilities required by the application.

They do not mention any particular provider or database.

Now define the application:

```rust
struct PaymentApplication<L, G> {
    ledger: L,
    gateway: G,
}

impl<L: Ledger, G: Gateway> PaymentApplication<L, G> {
    fn pay(
        &mut self,
        payment: Payment,
    ) -> Result<(), PaymentError> {
        if payment.cents == 0 {
            return Err(PaymentError::InvalidAmount);
        }

        self.gateway.capture(&payment)
            .map_err(|_| PaymentError::CaptureFailed)?;

        self.ledger.record(&payment)
            .map_err(|_| PaymentError::LedgerFailed)?;

        Ok(())
    }
}
```

The application is generic over its dependencies.

It requires:

- A type implementing `Ledger`.
- A type implementing `Gateway`.

It does not require PostgreSQL, a particular payment provider, or an HTTP client.

The compiler verifies that the supplied dependencies implement the required traits.

This is dependency inversion expressed through Rust's trait system.

### What does the generic design achieve?

Consider:

```rust
PaymentApplication<PostgresLedger, StripeGateway>
```

This application uses a PostgreSQL-backed ledger and a particular payment gateway adapter.

Now consider:

```rust
PaymentApplication<MemoryLedger, FakeGateway>
```

This application uses in-memory implementations.

Both satisfy the same contracts.

The payment use case does not need to change when the implementations change.

This is the core benefit of ports and adapters.

---

## 7. Implementing adapters

An adapter implements a port and translates between the application's contract and an external system.

The application defines the port. The adapter provides the implementation.

### 7.1 In-memory ledger adapter

An in-memory ledger can store payments in a collection.

```rust
use std::collections::VecDeque;

struct MemoryLedger(VecDeque<Payment>);

impl Ledger for MemoryLedger {
    fn record(
        &mut self,
        payment: &Payment,
    ) -> Result<(), PaymentError> {
        self.0.push_back(payment.clone());
        Ok(())
    }
}
```

This adapter does not communicate with a database.

It simply stores the payments in memory.

It still implements the same `Ledger` contract.

### 7.2 Fake gateway adapter

A simple gateway can simulate successful capture:

```rust
struct ApprovedGateway;

impl Gateway for ApprovedGateway {
    fn capture(
        &self,
        _: &Payment,
    ) -> Result<(), PaymentError> {
        Ok(())
    }
}
```

This implementation always approves the operation.

It is useful for testing ordinary application behaviour, but it does not simulate provider failures or real financial transactions.

### 7.3 A real database adapter

A database adapter would implement the same `Ledger` trait.

Its responsibilities might include:

1. Receiving the application's `Payment`.
2. Mapping it to a database representation.
3. Executing an insert or update.
4. Translating database failures into application-facing errors.

Conceptually:

```rust
struct PostgresLedger {
    // Database connection or pool
}

impl Ledger for PostgresLedger {
    fn record(
        &mut self,
        payment: &Payment,
    ) -> Result<(), PaymentError> {
        // Convert Payment into a database representation.
        // Execute the database operation.
        // Translate failures into PaymentError.
        todo!()
    }
}
```

This is an illustrative adapter skeleton, not a complete PostgreSQL implementation.

The application should not need to understand SQL errors, connection pool types, or database row structures.

Those concerns belong inside the adapter.

### 7.4 A real payment provider adapter

The same idea applies to an external payment API.

```rust
struct ExternalGateway {
    // Provider client
}

impl Gateway for ExternalGateway {
    fn capture(
        &self,
        payment: &Payment,
    ) -> Result<(), PaymentError> {
        // Translate Payment into provider request.
        // Call the external provider.
        // Translate provider response into application result.
        todo!()
    }
}
```

The adapter handles:

- Provider-specific request structures.
- Authentication.
- Network communication.
- Provider-specific response codes.
- Provider-specific errors.
- Mapping between provider terminology and application terminology.

The application only sees the `Gateway` port.

This protects the application from being coupled to the provider's SDK.

---

## 8. Dependency direction

One of the most important aspects of Hexagonal Architecture is dependency direction.

Consider these components:

- Application core
- Database adapter
- Payment adapter
- HTTP adapter

A common misconception is that because the application calls a database, the application must depend on the database implementation.

That is not necessary.

The application depends on the `Ledger` trait. The database adapter implements that trait.

```text
        APPLICATION CORE
                |
                v
          Ledger Trait
                ^
                |
        Postgres Adapter
```

The application owns the abstraction. The infrastructure depends on it by implementing it.

This is an example of the Dependency Inversion Principle introduced earlier in the book.

The runtime interaction and the source-code dependency are not the same thing.

At runtime:

```text
Application ---> Postgres Adapter
```

The application invokes the adapter's implementation through the port.

At the source-code level:

```text
Postgres Adapter ---> Application-owned Ledger Trait
```

The adapter imports or otherwise implements the contract defined by the application core.

This distinction is essential.

The application does not need to import PostgreSQL types merely because a PostgreSQL adapter eventually performs the operation.

### Why this matters

Suppose the database changes from PostgreSQL to SQLite.

Without a clear boundary, database-specific assumptions may be spread throughout the application.

With ports and adapters:

1. The application continues to depend on `Ledger`.
2. A new SQLite adapter implements `Ledger`.
3. The composition of the application changes.
4. The use-case logic remains unchanged, provided the new adapter satisfies the same behavioural contract.

The architecture isolates the change.

However, this does not mean every database change is automatically free. Differences in transactions, isolation, queries, and data semantics may require adjustments to the port or application behaviour.

Abstraction reduces coupling; it does not eliminate differences between technologies.

---

## 9. Adapter ownership and translation

An adapter is responsible for translating between two different worlds.

For example, a payment provider might return:

```text
Provider response:
    code = "CAPTURE_SUCCESS"
    transaction_ref = "TX-83921"
```

The application may not need to understand these provider-specific values.

The adapter can translate the response into an application-owned result:

```rust
#[derive(Debug)]
struct CaptureReceipt {
    transaction_id: String,
}
```

Likewise, a database may represent an order using several rows, while the domain model represents it as one aggregate.

The persistence adapter translates between the database representation and the application's domain representation.

This separation prevents infrastructure concerns from leaking inward.

### Error translation

Different infrastructure systems have different failure models.

A database might return:

- Connection failure.
- Constraint violation.
- Timeout.
- Deadlock.
- Serialization failure.

A payment provider might return:

- Card declined.
- Invalid request.
- Authentication failure.
- Provider unavailable.
- Duplicate transaction.

The application should receive errors that are meaningful to its own responsibilities.

For example:

```rust
#[derive(Debug)]
enum PaymentError {
    InvalidAmount,
    PaymentDeclined,
    ProviderUnavailable,
    LedgerUnavailable,
}
```

An adapter can translate a provider-specific error into `PaymentError`.

The application should not need to import an external SDK's error type.

However, error translation should not discard information that the application genuinely needs.

For example, an application may need to distinguish a declined payment from a temporary provider outage because the correct retry behaviour differs.

The port's error contract should preserve the distinctions that matter to the use case.

---

## 10. The transaction problem in the payment example

The original payment example performs two operations:

```text
1. Capture payment through gateway.
2. Record payment in ledger.
```

This looks straightforward, but it contains an important failure scenario.

Suppose:

1. The payment provider successfully captures the money.
2. The ledger database becomes unavailable.
3. Recording the payment fails.

The application returns an error, but the external payment has already happened.

The system now has a consistency problem.

```text
Payment Provider: Captured
Ledger:           Not Recorded
```

A database transaction cannot automatically roll back an operation performed by an independent payment provider.

This is an important distinction between local atomicity and distributed workflows.

### Possible approaches

The correct approach depends on the payment provider, business requirements, and failure model.

Some possible techniques include:

**Idempotency keys**

A unique key identifies a payment attempt so retries do not accidentally capture the same payment multiple times.

**Reconciliation**

A background process compares provider transactions with internal ledger records and repairs discrepancies.

**Durable payment states**

The application records states such as `Pending`, `Captured`, and `ReconciliationRequired` so that incomplete workflows can be recovered.

**Transactional outbox**

When application data and an event need to be stored together, an outbox can persist both within one database transaction. A separate process publishes the event.

**Compensating operations**

Some workflows support a refund or reversal when a later step fails. This is not the same as rolling back the original external operation.

These techniques connect to the event-driven architecture, repository, and unit-of-work chapters.

The important lesson is that **Hexagonal Architecture isolates dependencies, but it does not automatically guarantee atomicity or consistency across external systems.**

---

## 11. Testing through in-memory adapters

One of the most practical benefits of ports and adapters is that the application can be tested without running its real infrastructure.

We already have:

- `MemoryLedger`
- `ApprovedGateway`
- `PaymentApplication`

We can assemble them directly:

```rust
let ledger = MemoryLedger(VecDeque::new());
let gateway = ApprovedGateway;

let mut app = PaymentApplication {
    ledger,
    gateway,
};

let payment = Payment {
    id: 1,
    cents: 5000,
};

let result = app.pay(payment);
```

The application executes using in-memory implementations.

There is no HTTP server, external payment provider, or database required.

### Testing failure behaviour

A useful test should also verify how the application behaves when a dependency fails.

For example:

```rust
struct FailingGateway;

impl Gateway for FailingGateway {
    fn capture(
        &self,
        _: &Payment,
    ) -> Result<(), PaymentError> {
        Err(PaymentError::ProviderUnavailable)
    }
}
```

This adapter simulates a provider outage.

The application can be tested to ensure that it does not proceed to ledger recording when capture fails.

Similarly, a failing ledger can test the application's handling of persistence failures.

These adapters make it possible to test failure paths deterministically.

### Fakes, stubs, and mocks

Testing terminology is useful here:

- **Stub:** returns predefined responses.
- **Fake:** provides a simplified working implementation, such as an in-memory repository.
- **Mock:** records or verifies expected interactions.

A `MemoryLedger` is a fake because it provides working in-memory storage.

An `ApprovedGateway` is closer to a stub because it returns a predefined successful result.

A more elaborate test double could record every capture request and allow tests to inspect which operations occurred.

Not every test needs a mocking framework. Rust traits and ordinary structs are often enough.

### What should be tested?

A useful testing strategy separates responsibilities:

| Test target | What to verify |
|---|---|
| Domain model | Business invariants and valid state transitions |
| Application use case | Correct coordination of domain logic and ports |
| Adapter | Correct translation to and from the external system |
| Integration | Actual interaction with a database or external service |
| End-to-end | Complete user-visible workflow |

In-memory adapters are excellent for application tests, but they do not prove that a PostgreSQL adapter generates correct SQL or that a provider integration works.

Those require adapter-specific and integration tests.

---

## 12. Generics versus trait objects

Rust offers multiple ways to supply implementations of ports.

The payment application uses generics:

```rust
struct PaymentApplication<L, G> {
    ledger: L,
    gateway: G,
}
```

This is a statically dispatched design.

The concrete types are known at compile time.

For example:

```rust
PaymentApplication<MemoryLedger, ApprovedGateway>
```

The compiler generates the necessary implementation for those concrete types.

Another approach uses trait objects:

```rust
struct PaymentApplication {
    ledger: Box<dyn Ledger>,
    gateway: Box<dyn Gateway>,
}
```

This uses dynamic dispatch.

The concrete implementation can be selected at runtime.

For example, application startup could choose between a test gateway and a real provider adapter based on configuration.

### Comparison

| Generics | Trait objects |
|---|---|
| Static dispatch | Dynamic dispatch |
| Concrete types known at compile time | Concrete implementation can be selected at runtime |
| Often enables more inlining | Uses dynamic dispatch through a vtable |
| Can produce more monomorphized code | Can reduce some monomorphization |
| May make types more complex | Often simplifies exposed application types |

Neither approach is universally superior.

Use generics when the implementation is naturally fixed for an application instance and static dispatch is useful.

Use trait objects when runtime selection, heterogeneous collections, or a simpler public type is more valuable.

Trait objects also have constraints: the trait must be dyn-compatible, and ownership and borrowing must be designed appropriately.

For example, an application may use `Box<dyn Gateway>` when it owns the selected gateway implementation.

This chapter introduces the architectural role of ports. Chapter 48 explores generics, trait objects, and dispatch in greater detail.

---

## 13. Composition: choosing the adapters

Ports and adapters do not decide which concrete implementations should be used.

Some part of the application must assemble the components.

This is often called the *composition root*.

For example:

```text
Application Startup
       |
       +----> Create Database Pool
       |
       +----> Create PostgresLedger
       |
       +----> Create ExternalGateway
       |
       +----> Create PaymentApplication
```

The composition root knows about the concrete implementations because its responsibility is to wire the system together.

This is one place where infrastructure dependencies are expected.

The application core remains independent.

A simplified Rust example:

```rust
let ledger = PostgresLedger::new(/* database pool */);
let gateway = ExternalGateway::new(/* provider client */);

let app = PaymentApplication {
    ledger,
    gateway,
};
```

The constructors are illustrative placeholders.

The important idea is that the application does not construct its own database client or payment SDK internally.

Instead, those dependencies are supplied from outside.

This connects to Chapter 31 on dependency injection.

Dependency injection is a technique for supplying dependencies. Hexagonal Architecture is a broader architectural approach that defines how the application boundary and its ports relate to external systems.

---

## 14. Organising a Rust project

A possible module structure is:

```text
src/
    main.rs

    domain/
        mod.rs
        payment.rs
        errors.rs

    application/
        mod.rs
        payment_service.rs
        ports.rs

    adapters/
        mod.rs
        http/
            mod.rs
            payment_handler.rs
        database/
            mod.rs
            postgres_ledger.rs
        gateway/
            mod.rs
            external_gateway.rs
```

The responsibilities are:

- `domain/` contains business concepts and rules.
- `application/` contains use cases and the ports they require or expose.
- `adapters/` contains infrastructure-specific implementations and external-interface translation.
- `main.rs` acts as the composition root.

This is only one possible layout.

A small application may keep the same responsibilities in fewer modules. A large system may organise modules by bounded context and use case instead.

Do not create a directory for every trait or force every adapter into a separate crate.

The architecture is defined by dependency direction and responsibility boundaries, not by the number of folders.

### Rust visibility and boundaries

Rust's module system can help enforce architectural boundaries.

For example:

- Keep infrastructure-specific structs private to adapter modules where possible.
- Expose application ports only where other modules need them.
- Avoid making every internal type `pub`.
- Use `pub(crate)` when a capability should be accessible only within the crate.
- Keep domain types independent of external SDK types.

A module boundary is useful only when it protects a meaningful responsibility.

A directory structure that looks architectural but permits arbitrary cross-module access does not automatically enforce the architecture.

---

## 15. When Hexagonal Architecture helps

Hexagonal Architecture is particularly useful when an application has multiple external dependencies or must support different ways of interacting with the same core logic.

Examples include:

**Payment systems**

The same payment use case may need to work with multiple payment providers.

**Business applications**

A use case may be invoked through HTTP, a CLI, a scheduled job, or a message consumer.

**Database-backed applications**

The application should not need to know the database driver's types.

**Background processing**

A worker can invoke application use cases without going through HTTP handlers.

**Testing-heavy systems**

In-memory adapters can test application behaviour without external services.

**Systems with replaceable infrastructure**

The application may need to run with real infrastructure in production and simplified implementations in tests.

### When it may be unnecessary

A small utility with no meaningful business logic and only one simple external interaction may not benefit from introducing several ports and adapters.

For example, a script that reads one file, transforms its contents, and writes another file may be perfectly understandable without a full hexagonal architecture.

Introducing an interface for every function can create more complexity than it removes.

The goal is not to abstract every dependency.

The goal is to isolate dependencies that represent meaningful change boundaries or testing boundaries.

---

## 16. Common mistakes

### 1. Treating every function as a port

A port should represent a meaningful application capability or interaction.

Creating traits for trivial internal functions can introduce unnecessary indirection.

### 2. Defining ports around infrastructure

An interface named `PostgresDatabase` or `StripeClient` usually exposes a technology choice rather than an application capability.

Prefer contracts such as `Ledger` or `PaymentGateway` when those represent what the application actually needs.

### 3. Letting infrastructure types leak inward

If the domain model starts importing provider SDK types or database-specific row structures, the boundary has weakened.

Adapters should perform the translation.

### 4. Putting business rules inside adapters

An HTTP adapter should parse requests and translate responses. It should not independently decide whether an order can be paid.

Domain rules belong in the domain model; use-case coordination belongs in the application layer.

### 5. Confusing dependency direction with runtime execution

The application invokes an adapter at runtime, but the adapter implements an application-owned contract at the source-code level.

Both perspectives matter.

### 6. Assuming interfaces guarantee good architecture

A project can have dozens of traits and still be tightly coupled.

The contracts must represent meaningful responsibilities and remain stable enough to protect the core.

### 7. Believing in-memory tests prove infrastructure correctness

An in-memory adapter can test application behaviour, but it cannot prove that the real database adapter handles SQL transactions correctly.

Adapter-specific integration tests are still necessary.

### 8. Assuming ports and adapters solve distributed consistency

A payment provider and a database do not automatically participate in one atomic transaction.

Failure recovery, idempotency, reconciliation, and compensating operations still need deliberate design.

---

## 17. Exercises

### Exercise 1 — Adapt an HTTP weather API to a domain port

Design an application that needs the current weather for a location.

Define a port representing the capability the application requires.

Then design an HTTP adapter that communicates with an external weather API.

Identify:

- The application-owned interface.
- The provider-specific request and response types.
- Where response translation occurs.
- Which errors should be exposed to the application.

The application should not need to understand the external provider's JSON structure.

### Exercise 2 — Test the application with memory adapters

Extend the payment application with a memory-based ledger and a fake payment gateway.

Write tests for:

- Successful payment capture and ledger recording.
- Provider failure.
- Ledger failure.
- Invalid payment amount.

Verify that a provider failure prevents ledger recording.

### Exercise 3 — Map provider errors to application errors

Imagine a payment provider returns:

- `CARD_DECLINED`
- `AUTH_FAILED`
- `SERVICE_UNAVAILABLE`
- `DUPLICATE_TRANSACTION`

Design an application-level error enum.

Explain how the adapter translates provider errors into application errors and why exposing the provider's error type throughout the application would create coupling.

### Exercise 4 — Separate input parsing from use-case logic

Design an HTTP endpoint that accepts a payment request.

Separate:

1. HTTP request parsing.
2. Input validation.
3. Construction of the application request.
4. Invocation of the payment use case.
5. Translation of the application result into an HTTP response.

Explain why the application should not need to know about HTTP status codes or request objects.

### Exercise 5 — Explain when ports become wrapper overload

Consider a small program that reads a configuration file and prints a report.

A developer creates:

- A `FileReader` trait.
- A `ConfigParser` trait.
- A `ReportBuilder` trait.
- A `ConsoleWriter` trait.
- A separate adapter for every operation.

Evaluate whether this architecture is justified.

Which boundaries provide meaningful value? Which abstractions might be unnecessary?

Explain your decision based on change, testing, and complexity rather than the number of interfaces.

---

## Chapter summary

Hexagonal Architecture organises an application around its use cases and the capabilities it exposes or requires.

Its main concepts are:

- **Application core:** contains domain behaviour and use-case coordination.
- **Ports:** define contracts for interactions with the application.
- **Inbound ports:** expose application capabilities to external actors.
- **Outbound ports:** describe capabilities required from external systems.
- **Adapters:** implement ports and translate between external technologies and application contracts.
- **Composition root:** assembles the application with its chosen adapters.

In Rust, traits provide a natural way to express ports. Generics and trait objects provide different ways to supply their implementations.

The architecture allows HTTP, CLI, databases, external APIs, and test doubles to interact with the same application core without making the core depend on their implementation details.

It also makes testing easier because application behaviour can be exercised through in-memory adapters.

However, Hexagonal Architecture is not a guarantee of correctness. It does not automatically solve transaction boundaries, distributed consistency, error recovery, or poor domain modelling.

Its purpose is more specific:

**Protect the application's core from unnecessary dependence on the technologies and interfaces surrounding it.**

It is a dependency-direction technique, not a folder ritual.