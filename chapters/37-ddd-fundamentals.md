# Chapter 37

# Domain-Driven Design Fundamentals

## Learning objectives

By the end of this chapter, you should be able to:

- explain what Domain-Driven Design (DDD) is intended to solve;
- distinguish entities, value objects, aggregates, and domain services;
- use a shared language to describe business concepts;
- model domain rules with Rust types, constructors, and private fields;
- identify aggregate roots and define meaningful consistency boundaries;
- understand bounded contexts and why the same concept can have different meanings in different parts of a system;
- distinguish domain logic from application and infrastructure logic;
- recognise when DDD provides value and when it introduces unnecessary complexity.

---

## 1. What is Domain-Driven Design?

Software is usually built to solve a problem in some particular domain.

A banking application operates in the domain of financial transactions. A hospital management system operates in healthcare. An online marketplace operates in commerce. A logistics platform operates in transportation and delivery.

Each domain has its own concepts, terminology, rules, relationships, and constraints.

Consider an online ordering system. It might contain concepts such as:

- Customer
- Order
- Order Line
- Product
- Payment
- Shipment
- Refund
- Inventory
- Discount

These names might appear straightforward, but their actual meanings depend on the business rules.

For example, what does it mean for an order to be paid?

- Has the payment provider accepted the payment?
- Has the money been captured?
- Has the transaction been settled?
- Has the business recorded the payment in its accounting system?

These are not necessarily equivalent events.

A system that treats them as interchangeable may work under ordinary circumstances but fail when refunds, payment failures, delayed confirmations, or reconciliation are introduced.

This is the problem Domain-Driven Design addresses.

**Domain-Driven Design is an approach to software design that places the business domain and its rules at the centre of the model.**

Rather than beginning with database tables, controllers, or framework conventions, we first try to understand the problem the software is supposed to represent.

DDD encourages developers to:

1. Understand the domain.
2. Identify its important concepts and relationships.
3. Establish a shared vocabulary.
4. Model business rules explicitly.
5. Define boundaries around related concepts.
6. Keep the model understandable as the system grows.

DDD is not a programming language, framework, or mandatory architecture. It is a collection of modelling techniques and design principles.

It can be implemented in Rust, Java, C#, Python, or almost any language capable of expressing meaningful types and boundaries.

### The domain is not the database

Imagine a database table:

```text
orders
------
id
customer_id
paid
total
created_at
```

This table describes how order information is stored.

It does not necessarily describe what an order means.

A database row can contain `paid = true`, but the domain model should determine whether an order is allowed to transition into that state.

For example:

- An empty order cannot be paid.
- An already-paid order cannot be paid again.
- A cancelled order cannot be shipped.
- A refunded order should not be treated as an ordinary paid order.

These are domain rules, not merely database constraints.

The database can help enforce them, but the meaning of the rules belongs to the domain.

This distinction is important: **the persistence model describes storage, while the domain model describes the rules and concepts of the business.**

---

## 2. Ubiquitous Language

One of the central ideas in DDD is the *ubiquitous language*.

It means that developers and domain experts should use a consistent vocabulary when discussing and implementing the system.

A domain expert might be a bank employee, accountant, logistics manager, doctor, or someone who understands the actual business process.

Developers should not independently invent interpretations of business terminology.

Consider a payment system.

A product manager says:

> The payment is authorised, but the money has not been captured yet.

If the implementation represents both states with:

```rust
paid: bool
```

then important business information has already been lost.

The system has collapsed two different concepts into one boolean.

A more expressive model might distinguish them:

```rust
enum PaymentStatus {
    Pending,
    Authorized,
    Captured,
    Failed,
    Refunded,
}
```

Now the code uses terminology that more closely represents the business process.

The names are not merely documentation. They influence how the system can be understood and how its rules can be expressed.

### Why shared language matters

Suppose a team uses the following terms inconsistently:

| Term | Possible interpretations |
|---|---|
| Customer | A registered account, a person who placed an order, or a billing entity |
| Payment | An authorization, a capture, or a settled transaction |
| Order | A shopping cart, a submitted purchase, or a fulfilled purchase |
| Product | A catalogue item, an inventory unit, or a purchasable offering |

If different developers attach different meanings to these terms, the resulting code may contain inconsistent assumptions.

A shared language reduces that ambiguity.

It also makes conversations about the software more precise. Instead of discussing a vague boolean or database field, the team can discuss a specific business state and its allowed transitions.

### Discovering the language

Useful techniques include:

- discussing real workflows with domain experts;
- asking what happens in exceptional situations;
- identifying terms that have multiple meanings;
- documenting business rules in ordinary language;
- using examples to clarify ambiguous requirements;
- reviewing whether the code's names reflect the actual domain.

A particularly useful technique is to ask questions about transitions:

- What must be true before this operation?
- What changes after it succeeds?
- Can it be reversed?
- Who is allowed to perform it?
- What happens if it fails halfway through?

These questions often reveal rules that are missing from an initial database-oriented design.

---

## 3. Entities and Value Objects

Two fundamental building blocks of a domain model are entities and value objects.

They represent different ways of thinking about identity.

### 3.1 Entities

An entity is an object whose identity matters independently of its current attributes.

Consider an order.

An order may initially contain one item, later contain five items, and eventually become paid. Its attributes change, but it remains the same order.

We identify it using an identity such as `OrderId`.

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct OrderId(u64);

struct Order {
    id: OrderId,
    paid: bool,
}
```

Two orders might have identical attributes but still be different entities.

```text
Order A:
    id = 101
    paid = false

Order B:
    id = 102
    paid = false
```

Their current attributes are identical, but their identities differ.

An entity is therefore identified by its identity rather than by comparing all its attributes.

In Rust, we can implement identity-based equality explicitly:

```rust
impl PartialEq for Order {
    fn eq(&self, other: &Self) -> bool {
        self.id == other.id
    }
}

impl Eq for Order {}
```

This is a deliberate modelling decision. Deriving `PartialEq` would compare all fields instead, which may not represent entity identity.

Typical entities include:

- Users
- Orders
- Bank accounts
- Employees
- Vehicles
- Products with persistent catalogue identities
- Reservations

Not every struct in an application needs to be an entity. Identity is a domain concept, not something automatically implied by using a database ID.

### 3.2 Value objects

A value object is defined by the information it contains rather than by a persistent identity.

Consider a delivery address.

Two address values containing the same street, city, and postal code may represent equivalent values even if they were created separately.

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Address {
    street: String,
    city: String,
    postal_code: String,
}
```

Value objects are commonly compared by their contents.

Typical examples include:

- Money
- Coordinates
- Dates and time ranges
- Measurements
- Email addresses
- Postal addresses
- Product quantities
- Currency amounts

A value object should ideally be immutable after construction. Instead of changing its internal fields arbitrarily, we create a valid value and expose operations that preserve its rules.

Rust supports this naturally through private fields and controlled constructors.

For example:

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct EmailAddress(String);

impl EmailAddress {
    fn new(value: String) -> Result<Self, &'static str> {
        if value.is_empty() || !value.contains('@') {
            return Err("invalid email address");
        }

        Ok(Self(value))
    }

    fn as_str(&self) -> &str {
        &self.0
    }
}
```

This is a deliberately simplified validation example, not a complete email-standard validator.

The important idea is that callers cannot construct an `EmailAddress` through its private field. They must use the constructor, which provides a controlled validation boundary.

### 3.3 Entity versus value object

| Property | Entity | Value object |
|---|---|---|
| Identity | Has its own identity | No independent identity required |
| Equality | Usually based on identity | Based on contained values |
| Changes | Attributes may change over time | Preferably replaced with a new valid value |
| Example | Order | Money |
| Main concern | Who or what is this? | What value does this represent? |

A common mistake is to classify everything with an ID as an entity and everything without one as a value object.

The actual distinction is conceptual.

A customer may be an entity because the business needs to recognise the same customer across time. A postal address associated with that customer may be a value object because its meaning comes from its contents.

A value object can be stored in a database. An entity can contain value objects. Persistence decisions do not determine their domain classification.

---

## 4. Modelling Domain Values with Rust

Rust's type system is particularly useful for making domain concepts explicit.

Instead of representing every value using primitive types, we can introduce types that communicate meaning.

Consider:

```rust
let customer_id: u64 = 42;
let order_id: u64 = 42;
```

Both values have the same underlying type. The compiler cannot distinguish them.

A programmer could accidentally pass an order ID where a customer ID is expected.

Newtypes solve this problem:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct CustomerId(u64);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct OrderId(u64);
```

Now these are distinct types.

A function expecting an `OrderId` cannot accidentally receive a `CustomerId`.

This is a small example of a broader principle:

**Represent domain distinctions in the type system instead of relying entirely on comments and conventions.**

### Money as a value object

The original example uses:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Money(u64);
```

This is useful for demonstrating a newtype, but it is not a complete representation of money.

Money requires at least an amount and a currency. A value of 500 minor units could mean five dollars, five euros, or five hundred yen depending on the currency and its unit conventions.

A more meaningful model might be:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Currency {
    USD,
    EUR,
    INR,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Money {
    minor_units: u64,
    currency: Currency,
}
```

The amount is stored in minor units to avoid ordinary binary floating-point representation problems for financial values.

For example, an amount of ₹125.50 could be represented as 12,550 paise.

The model should also define arithmetic rules.

Adding money in different currencies should not silently produce a result:

```rust
#[derive(Debug)]
enum MoneyError {
    CurrencyMismatch,
    Overflow,
}

impl Money {
    fn checked_add(self, other: Self) -> Result<Self, MoneyError> {
        if self.currency != other.currency {
            return Err(MoneyError::CurrencyMismatch);
        }

        let minor_units = self
            .minor_units
            .checked_add(other.minor_units)
            .ok_or(MoneyError::Overflow)?;

        Ok(Self {
            minor_units,
            currency: self.currency,
        })
    }
}
```

This example deliberately avoids exchange-rate conversion. Currency conversion is a separate domain operation that requires an exchange-rate source, timestamp or rate policy, and rounding rules.

The important lesson is that a `Money` value is not simply an integer. It has meaning and constraints.

### Primitive obsession

*Primitive obsession* is the tendency to represent meaningful domain concepts using generic primitive types everywhere.

For example:

```rust
fn transfer(
    from: u64,
    to: u64,
    amount: f64,
) {
    // ...
}
```

The signature does not communicate whether `from` and `to` are account IDs, user IDs, or transaction IDs. It also does not express which currency the amount represents.

A stronger API could use:

```rust
fn transfer(
    from: AccountId,
    to: AccountId,
    amount: Money,
) {
    // ...
}
```

Now the function communicates more of the domain through its types.

This improves readability and prevents certain categories of invalid operations from being expressed.

---

## 5. Aggregates and Aggregate Roots

Entities and value objects help us represent individual concepts. Aggregates help us control how related concepts are changed together.

An **aggregate** is a group of related domain objects treated as a consistency boundary.

It has an aggregate root: the entity through which external code accesses and modifies the aggregate.

Consider an order containing multiple order lines.

```text
Order
 |
 +-- OrderLine
 |
 +-- OrderLine
 |
 +-- OrderLine
```

The `Order` is the aggregate root. Its lines belong to the order and should be changed through operations controlled by the root.

Why?

Because the order has rules that involve its internal state.

For example:

- An order cannot be paid when it contains no lines.
- An order cannot be modified after payment.
- An order's total must reflect its lines.
- An order cannot contain a line with an invalid quantity.

If external code can freely modify the order and its lines, these rules become difficult to guarantee.

### 5.1 Protecting invariants

An invariant is a condition that must remain true for an object or aggregate to be valid.

For an order, possible invariants include:

- The order must contain at least one line before payment.
- A line must have a positive quantity.
- The order cannot be paid twice.
- A paid order cannot accept new lines.

The aggregate root is responsible for protecting the invariants that belong to its consistency boundary.

Here is a more controlled version of the order example:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct OrderId(u64);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Money(u64);

#[derive(Debug, Clone, PartialEq, Eq)]
struct OrderLine {
    sku: String,
    quantity: u32,
    unit_price: Money,
}

#[derive(Debug)]
struct Order {
    id: OrderId,
    lines: Vec<OrderLine>,
    paid: bool,
}

#[derive(Debug)]
enum OrderError {
    EmptySku,
    InvalidQuantity,
    EmptyOrder,
    AlreadyPaid,
    OrderAlreadyPaid,
    TotalOverflow,
}
```

The line constructor validates the line before it becomes part of an order:

```rust
impl OrderLine {
    fn new(
        sku: String,
        quantity: u32,
        unit_price: Money,
    ) -> Result<Self, OrderError> {
        if sku.trim().is_empty() {
            return Err(OrderError::EmptySku);
        }

        if quantity == 0 {
            return Err(OrderError::InvalidQuantity);
        }

        Ok(Self {
            sku,
            quantity,
            unit_price,
        })
    }
}
```

The order controls how its internal collection changes:

```rust
impl Order {
    fn new(id: OrderId) -> Self {
        Self {
            id,
            lines: Vec::new(),
            paid: false,
        }
    }

    fn add_line(&mut self, line: OrderLine) -> Result<(), OrderError> {
        if self.paid {
            return Err(OrderError::OrderAlreadyPaid);
        }

        self.lines.push(line);
        Ok(())
    }

    fn total(&self) -> Result<Money, OrderError> {
        let mut total = 0_u64;

        for line in &self.lines {
            let line_total = (line.quantity as u64)
                .checked_mul(line.unit_price.0)
                .ok_or(OrderError::TotalOverflow)?;

            total = total
                .checked_add(line_total)
                .ok_or(OrderError::TotalOverflow)?;
        }

        Ok(Money(total))
    }

    fn pay(&mut self) -> Result<(), OrderError> {
        if self.lines.is_empty() {
            return Err(OrderError::EmptyOrder);
        }

        if self.paid {
            return Err(OrderError::AlreadyPaid);
        }

        self.paid = true;
        Ok(())
    }
}
```

The example uses private fields, so external code cannot directly access and mutate the order's internal collection or payment state.

Instead, it must use the operations exposed by `Order`.

The constructor for `OrderLine` protects line-level invariants, while `Order` protects rules involving the complete order.

The `Money(u64)` representation remains simplified here: it does not include currency. The example focuses on aggregate behaviour rather than implementing a complete financial model.

### 5.2 Why not expose mutable fields?

Imagine this API:

```rust
pub struct Order {
    pub lines: Vec<OrderLine>,
    pub paid: bool,
}
```

Any caller could write:

```rust
order.paid = true;
order.lines.clear();
```

The resulting object would be paid but empty.

If the domain prohibits this state, the public fields have made the invariant unenforceable through the intended API.

Private fields and controlled methods provide a boundary around valid state transitions.

This does not mean every field in every Rust struct should be private. It means that when an object is responsible for maintaining invariants, its API should not permit arbitrary modifications that bypass those invariants.

### 5.3 Aggregate boundaries are consistency boundaries

An aggregate is not simply a collection of structs placed together.

It defines which changes must be consistent together.

Suppose an order contains many order lines. If changing an order line must immediately update the order total and preserve order-level rules, it makes sense for those objects to belong to the same aggregate.

Now consider the customer who placed the order.

Should the entire customer entity be embedded inside the order aggregate?

Usually, no.

The order might store a `CustomerId` instead:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct CustomerId(u64);

struct Order {
    id: OrderId,
    customer_id: CustomerId,
    lines: Vec<OrderLine>,
    paid: bool,
}
```

The customer and order can have separate lifecycles and consistency rules.

An order can refer to a customer without owning the customer's complete domain state.

This is a useful aggregate design principle:

**Reference other aggregates by identity rather than making every related object part of one enormous aggregate.**

### 5.4 Avoid giant aggregates

A common modelling mistake is to place every related concept inside one aggregate.

Consider an e-commerce application:

```text
Store
 |
 +-- Customers
 |
 +-- Orders
 |
 +-- Products
 |
 +-- Inventory
 |
 +-- Payments
 |
 +-- Shipments
```

A single aggregate containing all these concepts would make even small operations expensive and difficult to coordinate.

Changing an address could require loading the entire store. Updating inventory might require locking unrelated orders. Payment processing could become coupled to catalogue operations.

Instead, define boundaries around concepts with their own consistency requirements.

For example:

```text
Customer Aggregate
    Customer
    Addresses

Order Aggregate
    Order
    Order Lines

Inventory Aggregate
    Stock Item
    Reserved Quantity

Payment Aggregate
    Payment
    Payment Status
```

These are illustrative boundaries, not universal rules. The correct boundaries depend on the domain's actual invariants and workflows.

An aggregate should be large enough to enforce its invariants, but not so large that unrelated operations become unnecessarily coupled.

### 5.5 Aggregates and transactions

Aggregates are closely related to persistence and transactions.

When an application loads an aggregate, changes it through its root, and saves it, the persistence operation should preserve the consistency rules that the aggregate represents.

This connects directly to Chapter 36.

A repository typically loads and saves aggregate roots. A unit of work coordinates persistence operations within a transaction boundary.

However, an important distinction must be made:

- An aggregate defines a domain consistency boundary.
- A database transaction defines an atomic persistence boundary.

They are related, but they are not automatically identical.

A system might update multiple aggregates in one database transaction. Alternatively, a workflow spanning multiple services may require eventual consistency, domain events, and compensating operations.

Do not assume that every aggregate interaction requires one giant transaction.

---

## 6. Domain Services and Application Services

Not every business operation naturally belongs to one entity or value object.

Sometimes a rule involves multiple domain objects or represents an operation that does not have a meaningful identity of its own.

DDD distinguishes domain services from application services.

### 6.1 Domain services

A domain service represents domain logic that does not naturally belong to a single entity or value object.

Consider a banking transfer.

The operation involves two accounts:

- The source account must have sufficient funds.
- The destination account must accept the transfer.
- The amount must be valid.
- Both sides of the operation must follow the bank's transfer rules.

A transfer policy could be represented by a domain service:

```rust
struct TransferService;

impl TransferService {
    fn validate(
        source: &Account,
        destination: &Account,
        amount: Money,
    ) -> Result<(), TransferError> {
        if amount.0 == 0 {
            return Err(TransferError::InvalidAmount);
        }

        if source.balance().0 < amount.0 {
            return Err(TransferError::InsufficientFunds);
        }

        if source.currency() != destination.currency() {
            return Err(TransferError::CurrencyMismatch);
        }

        Ok(())
    }
}
```

This is an illustrative validation fragment. A complete transfer implementation would also need to coordinate the actual account changes and persistence transaction.

The service has no meaningful identity. It exists to express a domain operation.

A domain service should still operate on domain concepts rather than becoming a general-purpose container for unrelated business functions.

If a rule naturally belongs to an entity, keep it on that entity.

For example, an order should generally own its own `pay` operation rather than requiring a generic service to modify its private fields.

### 6.2 Application services

An application service coordinates a use case.

It usually:

1. Receives a request.
2. Loads the required domain objects.
3. Calls domain operations.
4. Coordinates repositories or other ports.
5. Commits the changes.
6. Returns a result.

For example, an application service might coordinate an order payment:

```text
PayOrder use case

1. Receive OrderId.
2. Load the Order from OrderRepository.
3. Ask the Order to validate and perform its payment transition.
4. Coordinate payment-related operations.
5. Save the resulting state.
6. Commit the unit of work.
```

The application service controls the workflow, but it should not become the place where every business rule is implemented.

A useful distinction:

| Service type | Responsibility |
|---|---|
| Domain service | Expresses domain logic that does not naturally belong to one entity or value object |
| Application service | Coordinates a use case and the objects or ports it needs |
| Infrastructure service | Implements technical capabilities such as sending HTTP requests, accessing a database, or writing files |

The distinction is about responsibility, not necessarily about naming or folder structure.

### 6.3 A common mistake: service-heavy domain models

Some applications place nearly all logic inside service classes:

```text
OrderService
CustomerService
PaymentService
ProductService
InventoryService
```

These classes may become large collections of functions that directly manipulate data structures.

The result is sometimes called an *anemic domain model*: the objects mostly hold data while the actual rules live elsewhere.

An anemic model is not automatically wrong. Simple CRUD applications may benefit from straightforward data structures and application services.

However, when the domain has meaningful invariants and state transitions, moving all the logic into external services can make those rules harder to discover and enforce.

Prefer placing behaviour where it naturally belongs.

For example:

- `Order::add_line` protects order rules.
- `Money::checked_add` protects money arithmetic.
- `TransferService` coordinates a rule involving two accounts.
- `PayOrder` coordinates the application workflow.

---

## 7. Bounded Contexts

A bounded context defines the boundary within which a particular domain model and its terminology have a specific meaning.

This is one of the most important ideas in DDD.

Consider a company that operates an online marketplace.

It might have several business areas:

- Marketing
- Billing
- Shipping
- Inventory
- Customer Support

All of them may use the word `Customer`, but they do not necessarily mean the same thing.

### 7.1 The same name can represent different concepts

In the marketing context, a customer might be represented by:

```rust
struct Customer {
    email: String,
    marketing_preferences: Vec<String>,
    campaign_history: Vec<String>,
}
```

In the billing context:

```rust
struct Customer {
    billing_address: Address,
    tax_identifier: Option<String>,
    payment_terms: PaymentTerms,
}
```

In the shipping context:

```rust
struct Customer {
    delivery_addresses: Vec<Address>,
    delivery_instructions: Option<String>,
}
```

These are not necessarily three incorrect versions of one universal customer model.

They represent different views of a person or organisation for different business purposes.

Trying to combine every possible property into one global `Customer` struct can create unnecessary coupling.

For example:

```rust
struct Customer {
    email: String,
    marketing_preferences: Vec<String>,
    billing_address: Address,
    tax_identifier: Option<String>,
    delivery_addresses: Vec<Address>,
    delivery_instructions: Option<String>,
    // More fields from unrelated business areas...
}
```

Now a marketing change might affect billing code. A shipping requirement might introduce fields that have no meaning in the billing context.

A bounded context allows each part of the system to maintain a model that makes sense for its responsibilities.

### 7.2 Context boundaries are semantic boundaries

A bounded context is not simply a module or directory.

Two modules can share one model, and a single bounded context can contain multiple modules.

The important question is:

> Within which boundary does this terminology and model have a consistent meaning?

For example:

```text
Marketplace
 |
 +-- Marketing Context
 |      Customer
 |      Campaign
 |      Audience
 |
 +-- Billing Context
 |      Customer
 |      Invoice
 |      Payment
 |
 +-- Shipping Context
        Recipient
        Delivery
        Shipment
```

Notice that the shipping context might use `Recipient` rather than `Customer`.

The correct name depends on the actual language of that domain.

### 7.3 Context mapping

Bounded contexts do not exist in isolation. They often need to communicate.

For example, after an order is paid, the billing context may notify the shipping context that an order can be prepared for delivery.

The shipping context should not necessarily depend directly on the billing context's internal types.

Instead, the two contexts can communicate through an explicitly defined contract, such as an event or API message.

A simplified example:

```rust
struct OrderPaid {
    order_id: u64,
    customer_id: u64,
}
```

The receiving context translates this information into its own model.

This translation is important because the sender's model and the receiver's model may have different responsibilities.

### 7.4 Anti-corruption layers

An anti-corruption layer protects one model from being distorted by another system's terminology or design.

Suppose an external shipping provider returns:

```text
status = "IN_TRANSIT_02"
```

The application's shipping domain might use:

```rust
enum DeliveryStatus {
    Preparing,
    Dispatched,
    InTransit,
    Delivered,
    Failed,
}
```

An adapter translates the provider's representation into the application's domain representation.

The rest of the application does not need to understand the provider's internal status codes.

This is particularly useful when integrating with:

- Legacy systems
- Third-party APIs
- External payment providers
- Shipping services
- Acquired software systems
- Systems owned by other teams

An anti-corruption layer is not merely a data conversion function. Its purpose is to preserve the meaning and boundaries of the receiving domain.

Chapter 38 explores the architectural relationship between ports, adapters, and external systems in more detail.

---

## 8. Domain Events

A domain event represents something meaningful that has happened in the domain.

It is generally expressed in the past tense.

Examples:

- `OrderPlaced`
- `PaymentCaptured`
- `InventoryReserved`
- `ShipmentDispatched`
- `AccountDebited`

An event is different from a command.

A command requests that something happen:

```text
PayOrder
```

An event records that something happened:

```text
OrderPaid
```

This distinction matters because a command may fail, while an event represents a completed domain fact.

A simplified event type:

```rust
#[derive(Debug, Clone)]
struct OrderPaid {
    order_id: OrderId,
}
```

After an order is successfully paid, the application may publish an `OrderPaid` event.

Other parts of the system can react:

```text
OrderPaid
   |
   +-- Notify customer
   |
   +-- Begin shipment preparation
   |
   +-- Update sales reporting
```

This helps reduce direct dependencies between parts of the application.

However, domain events introduce additional design considerations:

- When is an event considered committed?
- What happens if publishing fails?
- Can consumers receive the same event more than once?
- How are events ordered?
- How are incompatible event versions handled?

For reliable publication, a transactional outbox can store the event in the same database transaction as the domain change. A separate process can publish it later.

Chapter 32 introduced event-driven architecture, while Chapter 36 discussed the transactional outbox and unit-of-work concerns.

DDD provides the vocabulary for meaningful domain events; event-driven architecture provides mechanisms for distributing and processing them.

---

## 9. Parsing, Validation, and Domain Construction

A domain model should not have to accept arbitrary untrusted input.

Consider an HTTP request:

```json
{
  "sku": "BOOK-001",
  "quantity": 3
}
```

The request arrives as external data. It might be missing fields, contain invalid values, or use an unexpected format.

The application should distinguish between:

1. Parsing external input.
2. Validating the input's basic structure.
3. Constructing valid domain values.
4. Executing domain operations.

A useful conceptual flow is:

```text
Untrusted Input
      |
      v
Parsing
      |
      v
Input Validation
      |
      v
Domain Construction
      |
      v
Domain Operations
```

For example, a request may contain a quantity of zero.

The parser can successfully read the integer, but the domain may reject it because an order line must have a positive quantity.

These are different kinds of correctness:

- Parsing asks whether the input can be interpreted.
- Domain validation asks whether the interpreted value is meaningful and allowed by the business.

A domain constructor is a useful boundary for enforcing such rules.

```rust
struct Quantity(u32);

impl Quantity {
    fn new(value: u32) -> Result<Self, &'static str> {
        if value == 0 {
            return Err("quantity must be positive");
        }

        Ok(Self(value))
    }
}
```

Once a `Quantity` has been constructed successfully, domain operations can rely on its invariant.

This is an example of making invalid states harder to represent.

It does not mean every rule belongs in a constructor. Some rules depend on the current state of an aggregate and must be checked when an operation is performed.

For example, a positive quantity is valid on its own, but adding a line to an already-paid order may still be forbidden.

---

## 10. DDD and Repository Boundaries

Chapter 36 introduced repositories and units of work.

DDD helps clarify what those abstractions should represent.

A repository is generally associated with an aggregate root rather than every individual object in the system.

For example:

```text
OrderRepository
    find(OrderId)
    save(Order)

CustomerRepository
    find(CustomerId)
    save(Customer)
```

An `OrderLine` usually does not need its own independent repository if it is part of the `Order` aggregate and cannot be modified independently.

The aggregate root controls access to its internal objects, while the repository provides a persistence boundary for the aggregate.

This avoids exposing internal persistence details throughout the domain model.

A useful separation is:

```text
Application Service
       |
       v
OrderRepository
       |
       v
Order Aggregate
       |
       v
Domain Rules
```

The exact implementation can vary.

A simple application may use direct query functions. A more complex application may use repository traits, transaction abstractions, and separate read models.

DDD does not require a repository for every type or a database abstraction for every application.

The goal is to preserve meaningful domain boundaries, not to maximise the number of interfaces.

---

## 11. DDD Is Not a Folder Structure

A common misunderstanding is that adopting DDD means creating folders named:

```text
entities/
value_objects/
aggregates/
repositories/
services/
events/
```

This may be a useful organisational choice in some projects, but it does not make the application domain-driven.

A project can have all these directories and still contain:

- Business rules scattered across controllers.
- Public fields that allow invalid states.
- Generic services with no clear responsibility.
- A single global model used by unrelated business areas.
- Persistence details leaking into domain code.

DDD is about modelling and boundaries, not folder names.

A small Rust project might begin with:

```text
src/
    main.rs
    order.rs
    customer.rs
    payment.rs
```

A larger project might organise modules around bounded contexts:

```text
src/
    marketing/
        mod.rs
        customer.rs
        campaign.rs

    billing/
        mod.rs
        customer.rs
        payment.rs
        invoice.rs

    shipping/
        mod.rs
        recipient.rs
        delivery.rs
```

Neither layout is automatically more domain-driven.

What matters is whether the modules represent meaningful responsibilities and whether their boundaries preserve the intended model.

Chapter 38 will explore how these boundaries connect to hexagonal architecture, ports, and adapters. Later chapters will examine layered architecture and other ways of organising application code.

---

## 12. When DDD Is Useful

DDD is particularly useful when the business domain has substantial complexity.

Examples include:

- Banking and financial systems.
- Insurance platforms.
- Healthcare applications.
- Logistics and supply-chain software.
- E-commerce platforms with complex order and payment lifecycles.
- Enterprise resource planning systems.
- Large multi-team business applications.

These systems often contain rules that are difficult to express through simple CRUD operations.

They may also contain multiple business areas with overlapping terminology but different responsibilities.

DDD gives teams a way to reason about that complexity.

### When DDD may be unnecessary

Not every application needs a rich domain model.

Consider:

- A static website.
- A simple personal notes application.
- A basic file conversion utility.
- A small CRUD application with almost no business rules.
- A short-lived internal script.

Introducing aggregates, bounded contexts, repositories, domain events, and multiple service layers may create more code than value.

A simple application can be well designed without implementing every DDD concept.

The goal is not to use DDD everywhere.

The goal is to recognise when the domain is complex enough to justify its modelling techniques.

### Common mistakes

**1. Treating every struct as an entity**

A struct does not become an entity merely because it exists in the domain module. Identity must matter to the domain.

**2. Treating every struct as a value object**

Some objects have lifecycles and identity that cannot be represented by comparing their fields.

**3. Creating one giant aggregate**

Large aggregates increase coupling and make unrelated operations harder to perform.

**4. Allowing external code to bypass aggregate rules**

Public mutable fields can make domain invariants unenforceable through the intended API.

**5. Putting every business operation into services**

Some operations belong directly to entities or value objects. Services should not become dumping grounds for domain logic.

**6. Creating one universal model for the entire company**

Different bounded contexts may need different representations of the same real-world concept.

**7. Confusing DDD with database design**

Database tables and domain concepts have different responsibilities. They may resemble each other, but they do not have to be identical.

**8. Applying DDD mechanically**

A pattern or technique should solve a real modelling problem. It should not be introduced simply because it appears in a textbook.

---

## 13. Exercises

### Exercise 1 — Identify entities and value objects

Design a simple library management system.

Identify which of the following should be entities and which should be value objects:

- Book
- Book Copy
- ISBN
- Member
- Membership Period
- Loan
- Fine Amount
- Library Address

Explain your decisions.

Do not assume that every book-related concept has the same identity requirements. A book title and a physical copy of that book can represent different domain concepts.

### Exercise 2 — Create a banking aggregate invariant

Design a `BankAccount` aggregate.

Consider these rules:

- An account cannot have a negative balance.
- A withdrawal cannot exceed the available balance.
- A closed account cannot accept withdrawals.
- A deposit must be greater than zero.

Implement the domain types and operations needed to enforce these rules.

Think about which fields should be private and which operations should be exposed.

### Exercise 3 — Identify a bounded context for shipping

Consider an online marketplace with billing, marketing, inventory, and shipping departments.

Define a shipping bounded context.

Identify:

- Its main domain concepts.
- Its responsibilities.
- Which information it needs from billing.
- Which information it needs from inventory.
- Which concepts should remain internal to shipping.

Explain why shipping might use a `Recipient` or `DeliveryAddress` instead of depending directly on the billing context's `Customer` type.

### Exercise 4 — Separate parsing from domain construction

Create a type representing a product quantity.

The external input is an unsigned integer.

The domain rule is that a quantity must be greater than zero.

Separate:

1. Reading the external value.
2. Constructing a valid domain quantity.
3. Using the quantity in an order operation.

Explain why successfully parsing an integer does not necessarily mean that it is a valid domain value.

### Exercise 5 — Define a domain error enum

Design a domain error type for an order.

Include errors for:

- Empty order.
- Invalid quantity.
- Already-paid order.
- Attempt to modify a paid order.
- Arithmetic overflow.

Explain why domain errors should describe meaningful domain failures rather than exposing database or HTTP error details.

### Exercise 6 — Design an aggregate boundary

Consider an e-commerce system containing customers, orders, products, inventory, and payments.

Propose aggregate boundaries.

For each aggregate, identify:

- Its root entity.
- Its internal entities or value objects.
- Its invariants.
- Which other aggregates it references by identity.

Explain why placing the entire marketplace inside one aggregate would be problematic.

### Exercise 7 — Domain service or entity operation?

Consider the following operations:

- Add an order line.
- Calculate a money value with checked arithmetic.
- Transfer funds between two bank accounts.
- Coordinate an order payment use case.
- Validate a delivery address.

Decide whether each operation belongs in an entity, value object, domain service, or application service.

Some operations may require additional domain context before their placement can be decided. Explain your reasoning rather than relying on names alone.

### Exercise 8 — Context mapping

A marketplace integrates with an external shipping provider.

The provider uses status codes that do not match the application's shipping terminology.

Design a translation boundary.

Explain:

- Which side owns the provider-specific status codes.
- Which side owns the application's `DeliveryStatus`.
- Where translation should happen.
- Why allowing provider types to spread throughout the domain creates coupling.

---

## Chapter summary

Domain-Driven Design places the business domain at the centre of software modelling.

Its core concepts provide different ways to reason about the system:

- **Ubiquitous language** gives developers and domain experts a shared vocabulary.
- **Entities** represent objects whose identity matters over time.
- **Value objects** represent concepts defined by their values.
- **Aggregates** define consistency boundaries and protect invariants through aggregate roots.
- **Domain services** express domain operations that do not naturally belong to a single entity or value object.
- **Application services** coordinate use cases.
- **Bounded contexts** define where a particular domain model and terminology have a consistent meaning.
- **Domain events** describe meaningful things that have happened in the business.

Rust provides useful tools for expressing these ideas:

- Newtypes distinguish domain identifiers and values.
- Private fields protect internal state.
- Constructors establish valid values.
- Enums represent explicit domain states.
- Methods enforce controlled state transitions.
- Traits define boundaries where abstraction is useful.

DDD is not a requirement to create a particular folder structure or introduce every architectural pattern.

It is a way to understand and model complex domains so that the software expresses the rules of the problem it is intended to solve.