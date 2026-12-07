# Chapter 39

# Layered Architecture and When It Helps

## Learning objectives

By the end of this chapter, you should be able to:

- describe presentation, application, domain, and infrastructure layers;
- understand the responsibilities of each layer;
- establish and enforce dependency direction;
- distinguish strict layering from pragmatic layering;
- understand how data moves between layers;
- recognise pass-through services and unnecessary abstractions;
- understand how layered architecture relates to Hexagonal Architecture;
- choose module boundaries based on responsibilities rather than package conventions.

---

## 1. The application that reaches SQL from a UI handler

Imagine an application with a checkout screen.

When a user clicks the checkout button, the application must:

1. Receive the request.
2. Validate the submitted information.
3. Calculate taxes.
4. Apply business rules.
5. Store the resulting order.
6. Return a response.

A poorly organised implementation might perform everything inside one handler:

```rust
fn checkout_handler(request: HttpRequest) -> HttpResponse {
    let subtotal = request.subtotal();

    let tax = subtotal * 8 / 100;
    let total = subtotal + tax;

    let connection = connect_to_database();
    connection.execute(
        "INSERT INTO orders ...",
        &[total],
    );

    HttpResponse::ok(total)
}
```

This is an illustrative example rather than a complete HTTP or database implementation.

The problem is not that the handler contains many lines. The problem is that it owns several unrelated responsibilities.

It knows about:

- HTTP requests and responses;
- business calculations;
- database connections;
- SQL statements;
- persistence operations.

Now imagine changing the tax policy, replacing the database, or adding a command-line interface.

All these changes potentially affect the same function.

This creates unnecessary coupling.

A better design separates responsibilities into layers.

**Layered Architecture organises an application into groups of responsibilities, with defined rules governing how those groups depend on each other.**

Instead of allowing every component to communicate with every other component, we establish boundaries.

---

## 2. What is Layered Architecture?

Layered Architecture is an architectural style in which software is divided into logical layers.

Each layer has a particular responsibility and provides capabilities to the layer above it.

A common arrangement is:

```text
+-----------------------------+
|       Presentation          |
+-----------------------------+
|       Application           |
+-----------------------------+
|          Domain             |
+-----------------------------+
|       Infrastructure        |
+-----------------------------+
```

These layers represent different concerns:

- Presentation handles interaction with users or external clients.
- Application coordinates use cases.
- Domain contains business concepts and rules.
- Infrastructure handles technical capabilities such as databases and external services.

The exact number of layers is not universal.

Some systems combine application and domain responsibilities. Others introduce additional layers for integration, persistence, or specific business capabilities.

The important part is that each boundary should represent a meaningful responsibility.

### Why separate layers?

Consider how different parts of an application change.

| Concern | Example change |
|---|---|
| Presentation | Replace an HTTP endpoint with a CLI command |
| Application | Introduce a new checkout workflow |
| Domain | Change tax or pricing rules |
| Infrastructure | Replace PostgreSQL with another database |

These changes belong to different responsibilities.

If the architecture separates them properly, a change in one area should not unnecessarily force changes throughout the application.

This is the central motivation behind layering.

---

## 3. The Presentation Layer

The presentation layer is responsible for interacting with external actors.

It can include:

- HTTP handlers;
- command-line interfaces;
- graphical user interfaces;
- message consumers;
- WebSocket handlers;
- API request and response types.

Its primary responsibility is translating between an external interaction and an application operation.

For example, an HTTP request might contain:

```json
{
    "subtotal": 10000,
    "currency": "INR"
}
```

The presentation layer receives this data, parses it, performs transport-level validation, constructs the appropriate application request, and invokes a use case.

A simplified example:

```rust
struct CheckoutRequest {
    subtotal: u64,
}

struct CheckoutResponse {
    total: u64,
}

fn checkout_handler(
    request: CheckoutRequest,
    service: &CheckoutService,
) -> Result<CheckoutResponse, String> {
    let total = service.checkout(request.subtotal)?;

    Ok(CheckoutResponse { total })
}
```

The example is intentionally small. A real application would generally use validated domain values rather than treating every integer as a meaningful monetary amount.

Notice what the handler does not do:

- It does not calculate the business tax policy.
- It does not execute SQL.
- It does not decide how an order is persisted.
- It does not own the complete checkout workflow.

It delegates those responsibilities.

### Presentation should not contain business policy

Suppose a tax rate changes from 8% to 10%.

If the calculation is embedded inside an HTTP handler, every other entry point may need to reproduce the same rule.

A CLI command or background worker could accidentally use a different calculation.

Instead, the presentation layer should invoke the application, which coordinates the relevant domain behaviour.

The same application operation can then be used by multiple entry points:

```text
HTTP Handler ----+
                 |
CLI Command -----+----> Checkout Use Case
                 |
Message Consumer-+
```

The presentation layer translates the incoming interaction. It does not define the business meaning of checkout.

---

## 4. The Application Layer

The application layer coordinates use cases.

A use case describes something the application allows an actor to accomplish.

Examples include:

- Register a customer.
- Place an order.
- Pay an invoice.
- Cancel a reservation.
- Transfer money.
- Generate a report.

The application layer determines the sequence of operations required to complete the use case.

Consider checkout:

```text
Checkout Use Case

1. Receive checkout request.
2. Load the customer's cart.
3. Validate the requested operation.
4. Calculate the order through domain behaviour.
5. Save the resulting order.
6. Return the checkout result.
```

The application layer coordinates the workflow.

It does not necessarily own the business rules used by that workflow.

### Example

```rust
struct CheckoutService;

impl CheckoutService {
    fn checkout(&self, subtotal: u64) -> Result<u64, String> {
        let tax = super::domain::tax(subtotal);
        let total = subtotal + tax;

        Ok(total)
    }
}
```

This simple example coordinates a calculation.

In a larger application, the application service might depend on repositories, payment gateways, and other capabilities.

```text
Checkout Application Service
          |
          +----> OrderRepository
          |
          +----> PaymentGateway
          |
          +----> Domain Order
```

The application service knows the sequence of operations, but the actual business rules should remain in the domain model.

### Application logic versus domain logic

This distinction is important.

Suppose a bank transfer requires:

- Checking that the amount is positive.
- Checking that the source account has sufficient funds.
- Updating both accounts.
- Recording the transaction.
- Sending a notification.

Some of these responsibilities belong to the domain. Others belong to the application workflow or infrastructure.

A useful separation:

| Responsibility | Appropriate location |
|---|---|
| An account cannot be overdrawn | Domain |
| A transfer must involve valid accounts | Domain |
| Load source and destination accounts | Application |
| Coordinate the transfer operation | Application |
| Save account changes | Infrastructure through a persistence boundary |
| Send an email | Infrastructure through a notification boundary |

The application layer coordinates the process; the domain layer defines the business rules.

### Application services are not mandatory for every function

A simple application may not need a separate service object for every operation.

A use case can be implemented as a function or a small module.

The architectural responsibility matters more than whether the code uses a struct named `Service`.

---

## 5. The Domain Layer

The domain layer contains the concepts and rules that define the problem the application solves.

It may contain:

- Entities;
- Value objects;
- Aggregates;
- Domain services;
- Domain events;
- Domain-specific errors;
- Business policies.

Chapter 37 explored these concepts in detail.

Consider a checkout system where tax is calculated according to a business policy.

```rust
mod domain {
    pub fn tax(subtotal: u64) -> u64 {
        subtotal * 8 / 100
    }
}
```

The function represents a domain rule.

It does not need to know whether the request came from HTTP, a CLI, or a message consumer.

It does not need to know whether the result will be stored in PostgreSQL or SQLite.

It only needs the information required to perform the calculation.

### Domain independence

A well-isolated domain model should not depend on infrastructure details.

For example, a domain entity should not need to import:

- An HTTP framework's request type;
- A PostgreSQL connection;
- A database row representation;
- A cloud provider's SDK;
- A filesystem handle.

These are external implementation concerns.

The domain may define concepts such as `Order`, `Money`, and `CustomerId`, but it should not need to know how those concepts are transported or persisted.

### Why the domain is often the most stable layer

Infrastructure and presentation technologies can change relatively frequently.

A web framework may be replaced. A database may be migrated. A payment provider may change its API.

The fundamental business rules may remain the same.

This makes the domain a natural centre for the application's important policies.

However, domain independence does not mean domain code never changes. Business requirements change too. The purpose is to prevent unrelated technical changes from forcing unnecessary changes to business logic.

---

## 6. The Infrastructure Layer

The infrastructure layer provides technical implementations needed by the application.

Examples include:

- Database access;
- File storage;
- HTTP clients;
- Message brokers;
- Email delivery;
- Logging;
- External API integrations;
- Cache implementations.

Consider a repository used by the application.

The application may define a contract:

```rust
trait OrderRepository {
    fn save(&mut self, order: &Order) -> Result<(), String>;
}
```

Infrastructure can implement that contract:

```rust
struct PostgresOrderRepository {
    // Database connection or pool.
}

impl OrderRepository for PostgresOrderRepository {
    fn save(&mut self, order: &Order) -> Result<(), String> {
        // Convert the domain order into a database representation.
        // Execute database operations.
        // Translate database errors.
        todo!()
    }
}
```

This is an illustrative skeleton, not a complete PostgreSQL implementation.

The important relationship is that the application defines what it needs, while infrastructure provides the technical implementation.

This is dependency inversion.

### Infrastructure is not the same as persistence

Persistence is one infrastructure responsibility, but infrastructure is broader.

A payment provider, email service, file system, message broker, and external API are all infrastructure concerns.

The application may interact with them through ports, traits, or other explicit boundaries.

Chapter 38 explored this arrangement through Hexagonal Architecture.

---

## 7. Dependency Direction

Separating code into layers is not enough.

The layers must also follow dependency rules.

A common dependency direction is:

```text
Presentation
     |
     v
Application
     |
     v
Domain

Infrastructure ---> Application-owned ports
Infrastructure ---> Domain types (where needed)
```

More explicitly:

- Presentation depends on application.
- Application depends on domain and the ports it requires.
- Infrastructure implements those ports.
- Domain depends on no infrastructure.

The central rule is:

**Dependencies should point toward the application's core policies rather than toward external implementation details.**

### Why does direction matter?

Consider this dependency:

```text
Domain ---> PostgreSQL
```

If domain code imports a database driver, the business model becomes coupled to a particular persistence technology.

Now consider:

```text
Application ---> OrderRepository
                       ^
                       |
                PostgreSQL Adapter
```

The application depends on an application-owned contract. Infrastructure implements it.

The source-code dependency points toward the application's abstraction.

At runtime, the application still invokes the concrete database adapter.

These are different perspectives:

- Source-code dependency describes which modules need to know about which types.
- Runtime interaction describes which component performs an operation.

A correct layered design considers both.

### The original checkout example

The following compact implementation demonstrates the direction:

```rust
mod domain {
    pub fn tax(subtotal: u64) -> u64 {
        subtotal * 8 / 100
    }
}

mod application {
    pub fn checkout(subtotal: u64) -> u64 {
        super::domain::tax(subtotal)
    }
}

mod presentation {
    pub fn print_total(subtotal: u64) {
        println!(
            "{}",
            super::application::checkout(subtotal)
        );
    }
}

fn main() {
    presentation::print_total(10_000);
}
```

The flow is:

```text
main
 |
 v
presentation
 |
 v
application
 |
 v
domain
```

Presentation invokes the application. The application invokes the domain rule.

The domain does not know that a presentation layer exists.

This example contains no infrastructure adapter because it does not persist anything or communicate with an external system.

A real application can introduce infrastructure through ports when required.

---

## 8. Strict Layering and Pragmatic Layering

There is more than one way to enforce layered architecture.

Two useful approaches are strict layering and pragmatic layering.

### 8.1 Strict layering

In strict layering, a layer can communicate only with the layer immediately below it.

For example:

```text
Presentation
     |
     v
Application
     |
     v
Domain
```

Presentation cannot directly access domain or infrastructure components. It must go through the application layer.

This creates a highly controlled dependency structure.

Advantages:

- Clear boundaries.
- Centralised use-case coordination.
- Easier enforcement of architectural rules.
- Reduced accidental coupling between distant layers.

Disadvantages:

- More delegation.
- Additional types and function calls.
- Simple operations may require unnecessary traversal.
- Some layers can become pass-through wrappers.

Strict layering can be useful when a system needs strong governance over how operations are performed.

### 8.2 Pragmatic layering

In pragmatic layering, components may access lower-level abstractions when doing so is reasonable and does not violate important boundaries.

For example, a presentation component might use a domain value object directly to validate or format a value.

```text
Presentation ------> Application
      |                  |
      |                  v
      +--------------> Domain
```

This does not mean presentation should execute business workflows or bypass application policies.

It means not every dependency needs to travel through an otherwise unnecessary intermediate layer.

Advantages:

- Less delegation.
- Fewer pass-through functions.
- More flexibility.
- Simpler implementations for small operations.

Disadvantages:

- Boundaries can become less obvious.
- Direct dependencies may spread over time.
- Developers need discipline to avoid bypassing application responsibilities.

### Comparison

| Concern | Strict layering | Pragmatic layering |
|---|---|---|
| Dependency rules | More restrictive | More flexible |
| Delegation | More common | Reduced where unnecessary |
| Boundary enforcement | Easier to formalise | Requires judgement |
| Boilerplate | Potentially higher | Often lower |
| Best suited to | Systems needing strong structural rules | Systems prioritising simplicity and meaningful boundaries |

Neither approach is automatically better.

The correct choice depends on the complexity of the application and the boundaries that need protection.

---

## 9. How Data Moves Between Layers

Layers frequently need to exchange data.

This introduces an important design question:

Should every layer use the same types, or should each layer define its own representation?

There is no universal answer.

The choice depends on whether the representations serve different responsibilities.

### Presentation DTOs

A Data Transfer Object (DTO) is a type used to carry data across a boundary.

For example, an HTTP request might use:

```rust
struct CheckoutRequest {
    subtotal: u64,
}
```

The application might use:

```rust
struct CheckoutCommand {
    subtotal: Money,
}
```

The domain might use:

```rust
struct Money {
    minor_units: u64,
}
```

These types represent related information, but they have different purposes.

- The request type represents external input.
- The command represents an application operation.
- The domain value represents a validated business concept.

The presentation layer can translate the request into an application command, and the application can construct or use valid domain values.

### Should every layer have separate DTOs?

No.

Creating a separate type for every function or every layer can generate unnecessary mapping code.

For example, if an application request and a domain value genuinely have the same meaning and lifecycle, introducing an additional wrapper may not provide useful separation.

Separate types are valuable when they protect different boundaries.

Examples:

- External API formats should not become domain models.
- Database rows should not automatically become domain entities.
- A public response should not expose internal fields accidentally.
- A domain type should not be forced to contain transport-specific metadata.

### Database models and domain models

A database might represent an order using:

```text
orders
------
id
customer_id
paid
```

and a separate table:

```text
order_lines
-----------
order_id
sku
quantity
unit_price
```

The domain might represent these as one aggregate:

```rust
struct Order {
    id: OrderId,
    customer_id: CustomerId,
    lines: Vec<OrderLine>,
    paid: bool,
}
```

The persistence adapter is responsible for translating between these representations.

The database structure does not have to mirror the domain structure.

This distinction becomes particularly useful when database schemas are optimised for queries, storage, or migration requirements.

---

## 10. Layers and Modules Are Not the Same Thing

A layer is a logical architectural responsibility.

A module is a language-level mechanism for organising code.

A folder is a filesystem organisation choice.

These concepts are related, but they are not interchangeable.

For example:

```text
src/
    presentation/
    application/
    domain/
    infrastructure/
```

This folder structure suggests a layered design.

However, it does not guarantee that the dependencies are correct.

A file inside `domain/` could still import a database driver. A presentation handler could still execute SQL directly.

The architecture is determined by the relationships between components, not their directory names.

### Rust module boundaries

Rust's module system provides tools for controlling visibility.

Consider:

```rust
mod domain {
    pub(crate) struct Order {
        // ...
    }
}
```

The `pub(crate)` visibility allows the type to be used within the crate but not exported as part of the crate's public API.

Likewise, private modules and private fields can help prevent unrelated components from reaching into internal implementation details.

A useful approach is to expose only the types and functions needed by other parts of the system.

This makes architectural boundaries more meaningful.

### A possible Rust project layout

A small layered application might use:

```text
src/
    main.rs

    presentation/
        mod.rs
        http.rs

    application/
        mod.rs
        checkout.rs
        ports.rs

    domain/
        mod.rs
        order.rs
        money.rs

    infrastructure/
        mod.rs
        postgres.rs
        payment_gateway.rs
```

A larger application may organise code by business capability instead:

```text
src/
    orders/
        mod.rs
        domain.rs
        application.rs
        repository.rs

    payments/
        mod.rs
        domain.rs
        application.rs
        gateway.rs

    customers/
        mod.rs
        domain.rs
        application.rs

    infrastructure/
        postgres.rs
        email.rs
```

The second layout keeps related business concepts closer together.

Neither layout is universally correct. The important thing is that module boundaries reflect responsibilities and enforce intended dependencies.

---

## 11. Layered Architecture and Hexagonal Architecture

Chapter 38 introduced Hexagonal Architecture.

Both approaches aim to control dependencies and isolate important application behaviour from infrastructure.

However, they emphasise different aspects of organisation.

### Layered Architecture

Layered Architecture primarily organises responsibilities into logical groups:

```text
Presentation
     |
Application
     |
Domain
     |
Infrastructure
```

Its central concern is separating responsibilities and controlling dependencies between layers.

### Hexagonal Architecture

Hexagonal Architecture organises the application around its use cases and the ports through which it interacts with external systems.

```text
             HTTP
              |
              v
        Inbound Port
              |
        Application Core
              |
        Outbound Ports
          /       \
         v         v
      Database   Payment API
      Adapter      Adapter
```

Its central concern is protecting the application core through explicit interaction contracts.

### Comparison

| Concern | Layered Architecture | Hexagonal Architecture |
|---|---|---|
| Main organisation | Logical responsibility layers | Application core and ports |
| Main boundary | Between layers | Between application and external actors/systems |
| Dependency control | Rules between layers | Core-owned ports and adapters |
| External interfaces | Usually handled by presentation | Represented by driving adapters |
| External capabilities | Usually handled by infrastructure | Represented by driven adapters |
| Main benefit | Separation of responsibilities | Isolation from external implementation details |

These approaches are not mutually exclusive.

A system can use layers internally and ports at its infrastructure boundary.

For example:

```text
HTTP Adapter
     |
     v
Presentation
     |
     v
Application
     |
     v
Domain
     ^
     |
Application-owned Ports
     ^
     |
Infrastructure Adapters
```

The layered structure describes the organisation of responsibilities. The ports and adapters describe how the core communicates with the external world.

A layered architecture can be implemented without strict hexagonal boundaries, and a hexagonal application does not have to use four named layers.

Choose the structure based on the actual complexity and dependency relationships.

---

## 12. Layers Can Become Pass-Through

One of the most common architectural problems is creating layers that do not represent meaningful responsibilities.

Consider this flow:

```text
HTTP Controller
      |
      v
Checkout Service
      |
      v
Checkout Manager
      |
      v
Checkout Repository
      |
      v
Database
```

Suppose every component merely receives an argument, forwards it to the next component, and returns the result.

The architecture has added several layers, but no meaningful policy or boundary.

For example:

```rust
fn checkout_controller(subtotal: u64) -> u64 {
    checkout_service(subtotal)
}

fn checkout_service(subtotal: u64) -> u64 {
    checkout_manager(subtotal)
}

fn checkout_manager(subtotal: u64) -> u64 {
    calculate_total(subtotal)
}
```

If these functions provide no validation, coordination, policy, or meaningful abstraction, they may be unnecessary.

This is sometimes called pass-through or boilerplate layering.

The problem is not the number of functions. The problem is that responsibilities have not actually been separated.

### When is a layer justified?

A layer is useful when it represents something meaningful:

- A different reason to change.
- A distinct responsibility.
- A boundary that protects internal details.
- A separate policy or workflow.
- An independent implementation choice.
- A useful testing or deployment boundary.

For example, an application service that coordinates payment capture, order persistence, and event publication has a meaningful responsibility.

A function that only forwards an argument to another function may not.

### Avoid architectural rituals

Do not create a `Service` type for every entity simply because a project template contains a service directory.

Do not create a repository for every struct if the abstraction provides no useful boundary.

Do not create a DTO for every function when the existing type already expresses the required contract.

The architecture should emerge from the responsibilities that need separation.

---

## 13. Choosing Layer Boundaries in Practice

When designing a new feature, ask a few questions.

### Question 1: Who interacts with this operation?

If the operation receives an HTTP request or CLI command, there is a presentation concern.

### Question 2: What use case is being performed?

Identify the application workflow.

For example, `PlaceOrder` or `TransferFunds`.

### Question 3: Which rules define correctness?

These belong in the domain model or domain services.

Examples include:

- An order cannot be paid twice.
- An account cannot be overdrawn.
- A reservation must not overlap another confirmed reservation.

### Question 4: What external capabilities are required?

Examples:

- Load an order.
- Save an account.
- Send an email.
- Capture a payment.

These may be represented by ports and implemented by infrastructure.

### Question 5: Does a separate layer provide a meaningful boundary?

If a component exists only to rename an argument and forward it, consider whether it is necessary.

This reasoning helps prevent both extremes:

- A single giant handler containing every responsibility.
- An overengineered application with dozens of empty layers.

---

## 14. When Layered Architecture Helps

Layered Architecture is useful when an application contains distinct responsibilities that change for different reasons.

Examples include:

**Business applications**

Presentation, business workflows, domain rules, and persistence often have clearly different responsibilities.

**Database-backed services**

Separating application operations from persistence details makes database changes easier to isolate.

**Multi-interface applications**

The same application logic may be used by HTTP, CLI, background jobs, or other interfaces.

**Large codebases**

Clear boundaries help teams understand where new behaviour belongs.

**Applications with evolving business rules**

A dedicated domain layer prevents business policies from becoming scattered across handlers and repositories.

### When it may be unnecessary

A tiny script, a simple command-line utility, or a straightforward CRUD application may not require four distinct layers.

A simple module structure can be enough.

Do not introduce architecture merely to imitate a larger system.

The goal is to manage actual complexity, not to make a small program resemble an enterprise application.

---

## 15. Common Mistakes

### 1. Treating folders as architecture

Creating `presentation`, `application`, `domain`, and `infrastructure` folders does not guarantee that dependencies follow the intended direction.

The relationships between components matter.

### 2. Putting business rules in presentation

Handlers should translate requests and responses, not independently implement business policies.

### 3. Putting every operation in the domain

The domain owns business rules, but it does not need to manage HTTP requests, database connections, or application workflows.

### 4. Making the application layer a pass-through

An application service should coordinate a meaningful use case. It should not exist merely to forward arguments.

### 5. Exposing infrastructure types inward

Domain and application code should not unnecessarily depend on database drivers, provider SDKs, or HTTP framework types.

### 6. Creating DTOs without a reason

Different representations are useful when they protect different boundaries. Duplicating identical structures without a meaningful distinction increases maintenance work.

### 7. Enforcing strict layering everywhere

Strict layering can improve control, but it can also force unnecessary delegation.

Choose strictness according to the complexity and requirements of the application.

### 8. Confusing layers with deployment boundaries

Four logical layers do not mean four services, processes, or containers.

A layered application can be a single deployable program.

Deployment architecture is a separate concern.

---

## 16. Exercises

### Exercise 1 — Map an existing project into layers

Choose an application you have built or are familiar with.

Identify:

- Presentation responsibilities.
- Application use cases.
- Domain concepts and rules.
- Infrastructure dependencies.

Draw a simple dependency diagram.

If a responsibility does not fit neatly into one layer, explain why.

### Exercise 2 — Find a dependency that crosses from domain to infrastructure

Consider a domain module that imports a PostgreSQL client and executes SQL directly.

Explain why this creates coupling.

Redesign the interaction using an application-owned repository contract and an infrastructure implementation.

Identify the direction of source-code dependencies.

### Exercise 3 — Remove a pass-through service

Consider:

```rust
fn controller(value: u64) -> u64 {
    service(value)
}

fn service(value: u64) -> u64 {
    manager(value)
}

fn manager(value: u64) -> u64 {
    calculate(value)
}

fn calculate(value: u64) -> u64 {
    value * 2
}
```

Identify which functions provide meaningful responsibilities.

Remove unnecessary delegation while preserving any boundaries that actually matter.

Explain why the resulting design is clearer.

### Exercise 4 — Explain strict and loose layering trade-offs

Design a small application with:

- An HTTP endpoint.
- A checkout use case.
- A tax calculation rule.
- A database repository.

Show how strict layering would organise the dependencies.

Then show a pragmatic design that avoids unnecessary delegation.

Explain which approach you would choose and why.

### Exercise 5 — Compare modules and folders as boundaries

Consider a Rust project containing:

```text
src/
    presentation/
    application/
    domain/
    infrastructure/
```

Explain why this directory structure does not automatically enforce layered architecture.

Discuss how Rust's module privacy, `pub`, `pub(crate)`, and private fields can help enforce meaningful boundaries.

---

## Chapter summary

Layered Architecture organises software around responsibilities.

Its common layers are:

- **Presentation:** handles external interactions and translates requests and responses.
- **Application:** coordinates use cases and workflows.
- **Domain:** contains business concepts, policies, and invariants.
- **Infrastructure:** provides technical implementations such as databases, external APIs, and messaging systems.

The most important architectural rule is dependency direction:

- Presentation depends on application.
- Application depends on domain and required abstractions.
- Infrastructure implements application-owned ports.
- Domain remains independent of infrastructure.

Strict layering restricts communication to adjacent layers, while pragmatic layering allows direct access where it does not violate meaningful boundaries.

Layered Architecture can be combined with Hexagonal Architecture. Layers organise responsibilities; ports and adapters isolate interactions with external systems.

The biggest mistake is assuming that more layers automatically mean better architecture.

A controller that calls a service that calls a manager that forwards to a repository is not necessarily well designed.

**Good layering separates responsibilities and protects meaningful boundaries. Bad layering only moves code around.**