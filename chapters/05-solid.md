# Chapter 5

# SOLID: Responsibilities, Substitution, and Contracts

## Learning objectives

By the end of this chapter, you should be able to:

- explain the five SOLID principles and the design pressures behind them;
- identify responsibilities and reasons for change in a component;
- choose appropriate extension points without introducing unnecessary abstraction;
- reason about behavioural substitutability and contracts;
- design focused traits around the needs of their consumers;
- invert dependencies between high-level policy and low-level implementation;
- recognize when SOLID improves a design and when applying it mechanically makes one worse.

## 1. SOLID is a vocabulary for design pressure

As software grows, certain problems appear repeatedly.

A service becomes difficult to modify because it handles too many unrelated operations. Adding a new behaviour requires editing several existing components. A new implementation technically satisfies a trait but behaves differently from what its callers expect. A component depends on a large interface even though it needs only one method. Business rules become tied to a particular database or external service.

These are not isolated problems. They are recurring design pressures.

SOLID is a collection of five principles intended to help developers reason about them:

| Principle | Central question |
|---|---|
| Single Responsibility Principle (SRP) | Does this component have a coherent responsibility and reason to change? |
| Open/Closed Principle (OCP) | Can new behaviour be introduced without repeatedly modifying stable code? |
| Liskov Substitution Principle (LSP) | Can one implementation replace another without breaking caller expectations? |
| Interface Segregation Principle (ISP) | Do consumers depend only on the capabilities they actually need? |
| Dependency Inversion Principle (DIP) | Does high-level policy depend on stable abstractions rather than volatile implementation details? |

SOLID originated in object-oriented design. Its ideas remain useful in Rust, but the translation is not one-to-one.

Rust does not use class inheritance in the traditional object-oriented sense. Instead, it provides:

- structs and enums for representing data and state;
- traits for describing shared behaviour;
- generics for compile-time abstraction;
- trait objects for runtime polymorphism;
- modules and visibility for controlling boundaries;
- ownership and borrowing for expressing resource relationships.

These features give us different ways to address the problems SOLID describes.

**An important distinction:** SOLID is not a collection of laws that every program must obey literally. It is a set of design heuristics. A design can be perfectly reasonable without introducing five layers of abstraction just to satisfy five principles.

The goal is not to maximize the number of traits, modules, or types. The goal is to make software easier to understand, test, extend, and change.

---

## 2. Single Responsibility Principle

The Single Responsibility Principle is commonly summarized as:

> A module should have one reason to change.

This is more useful than saying that a class or struct should do only one thing.

A component may perform several operations while still having one coherent responsibility. Conversely, a component containing only a few methods may have multiple unrelated reasons to change.

The important question is not how many methods a type contains. It is whether those methods belong to the same responsibility.

### 2.1 A service with too many responsibilities

Imagine a reporting service that:

1. downloads records from a remote server;
2. parses the records;
3. calculates a summary;
4. formats the result;
5. writes the report to a file;
6. sends a notification.

A simplified implementation might look like this:

```rust
struct ReportService;

impl ReportService {
    fn generate(&self) -> Result<(), String> {
        // Download records.
        // Parse records.
        // Calculate summary.
        // Format report.
        // Write report to disk.
        // Send notification.

        Ok(())
    }
}
```

The problem is not that the function is long. The deeper problem is that several independent requirements can force changes to the same component.

Consider these changes:

- The remote API changes its response format.
- The business changes how summaries are calculated.
- The report format changes.
- The storage system changes from local files to cloud storage.
- The notification provider changes.

Each change belongs to a different area of the system, yet all of them may require modifying `ReportService`.

This creates a concentration of unrelated knowledge.

It also makes testing harder. Testing the calculation may require dealing with file storage or network communication even though neither is relevant to the calculation itself.

### 2.2 Separate responsibilities by ownership

We can divide the work into focused components:

```rust
trait RecordSource {
    fn records(&self) -> Result<Vec<String>, String>;
}

trait RecordParser {
    fn parse(&self, records: &[String]) -> Result<Vec<u64>, String>;
}

trait SummaryWriter {
    fn write(&self, summary: u64) -> Result<(), String>;
}

fn generate_summary<S, P, W>(
    source: &S,
    parser: &P,
    writer: &W,
) -> Result<(), String>
where
    S: RecordSource,
    P: RecordParser,
    W: SummaryWriter,
{
    let records = source.records()?;
    let numbers = parser.parse(&records)?;

    let summary = numbers.iter().sum();

    writer.write(summary)?;

    Ok(())
}
```

The responsibilities are now more clearly separated:

| Component | Responsibility |
|---|---|
| `RecordSource` | Obtain records |
| `RecordParser` | Convert records into usable values |
| `generate_summary` | Coordinate the reporting workflow |
| `SummaryWriter` | Write the resulting summary |

Notice something important: `generate_summary` still performs several steps.

That does not violate SRP. Its responsibility is to coordinate the workflow. The individual operations belong to other components.

If the workflow itself changes, modifying `generate_summary` is reasonable. If the remote API changes, the record source should absorb that change instead.

### 2.3 Responsibility is not the same as method count

Consider a type representing a bank account:

```rust
struct Account {
    balance_cents: u64,
}
```

It might expose methods such as:

```rust
impl Account {
    fn deposit(&mut self, amount: u64) {
        self.balance_cents += amount;
    }

    fn withdraw(&mut self, amount: u64) -> bool {
        if amount > self.balance_cents {
            return false;
        }

        self.balance_cents -= amount;
        true
    }

    fn balance(&self) -> u64 {
        self.balance_cents
    }
}
```

These methods are different operations, but they all belong to the responsibility of maintaining and exposing account balance behaviour.

Splitting each method into a separate type would make the design worse.

The account is a coherent concept. Its operations are related by the same invariant: the balance must not become invalid.

This connects directly to Chapter 2's discussion of cohesion. A component with a coherent responsibility generally has stronger cohesion.

### 2.4 How to identify a responsibility

Ask:

- Which requirements can force this component to change?
- Do those requirements belong to the same area of the system?
- Does the component contain knowledge that belongs elsewhere?
- Can one part change without requiring unrelated parts to change?
- Can the component be tested without constructing unrelated infrastructure?

A useful warning sign is a component that contains business rules, database details, network protocols, formatting decisions, and logging behaviour all together.

However, do not split a component simply because it has multiple methods or performs multiple sequential steps.

**SRP is about coherent responsibility, not artificial minimalism.**

---

## 3. Open/Closed Principle

The Open/Closed Principle states that:

> Software entities should be open for extension but closed for modification.

At first, this sounds contradictory. How can software support new behaviour without changing existing code?

The idea is to identify parts of a system that should remain stable and provide controlled extension points around them.

When new requirements arrive, we want to add behaviour without repeatedly rewriting code that already works.

### 3.1 A decision that must be modified for every new case

Suppose an application calculates tax based on a region:

```rust
enum TaxRegion {
    Domestic,
    Export,
}

fn calculate_tax(region: TaxRegion, amount_cents: u64) -> u64 {
    match region {
        TaxRegion::Domestic => amount_cents * 8 / 100,
        TaxRegion::Export => 0,
    }
}
```

This is a reasonable design when the set of regions is small and known.

But imagine that the application later supports another region with a different tax rule.

We must modify the enum and the matching logic.

If this happens frequently, the calculation function becomes a central location that must be edited whenever a new policy is introduced.

That may be acceptable for a small, closed domain. It becomes inconvenient when policies are independently developed or frequently extended.

### 3.2 Extension through traits

We can represent tax calculation as a behaviour:

```rust
trait TaxPolicy {
    fn calculate(&self, amount_cents: u64) -> u64;
}

struct DomesticTax;

impl TaxPolicy for DomesticTax {
    fn calculate(&self, amount_cents: u64) -> u64 {
        amount_cents * 8 / 100
    }
}

struct ExportTax;

impl TaxPolicy for ExportTax {
    fn calculate(&self, _amount_cents: u64) -> u64 {
        0
    }
}

fn calculate<T: TaxPolicy>(
    policy: &T,
    amount_cents: u64,
) -> u64 {
    policy.calculate(amount_cents)
}
```

A new policy can now be introduced by implementing `TaxPolicy`:

```rust
struct ReducedTax;

impl TaxPolicy for ReducedTax {
    fn calculate(&self, amount_cents: u64) -> u64 {
        amount_cents * 5 / 100
    }
}
```

The generic calculation function does not need to know the details of every tax policy.

The extension happens through a new implementation.

This is one way to apply OCP in Rust.

### 3.3 Enums versus traits: an important design decision

The earlier enum was not inherently a bad design.

In fact, enums are often the better choice.

Consider two situations:

**Situation A: A fixed set of possibilities**

An application supports three payment states:

```rust
enum PaymentStatus {
    Pending,
    Completed,
    Failed,
}
```

These states are part of the application's domain. The application benefits from knowing the complete set of possibilities.

An enum is appropriate because the alternatives are finite and callers can handle them explicitly.

**Situation B: Independently developed implementations**

An application allows users to install different storage backends:

- local file storage;
- an in-memory store;
- a remote object store;
- a custom storage provider.

A trait may be more appropriate because new implementations can be introduced independently.

The difference is the expected direction of change.

| Prefer an enum when... | Prefer a trait when... |
|---|---|
| Alternatives are finite and known | Implementations may grow independently |
| Callers should handle every variant | Callers should depend on shared behaviour |
| The alternatives belong to one domain model | Different types provide a common capability |
| Exhaustive matching is valuable | Implementation-level extension is valuable |

### 3.4 OCP does not mean never modifying existing code

No practical system is completely closed to modification.

A new requirement may change the domain itself. A supposedly stable abstraction may turn out to be incorrect. A new feature may require revising existing contracts.

Trying to anticipate every possible extension creates unnecessary abstractions.

For example, building a plugin architecture for a program that will always have one fixed implementation is probably unnecessary.

The useful question is:

**Which parts of this system are likely to change, and which parts should remain stable while that change happens?**

Design extension points around credible requirements, not imaginary future possibilities.

---

## 4. Liskov Substitution Principle

The Liskov Substitution Principle is concerned with behavioural substitutability.

Its central idea is:

> A value of a particular type should be replaceable by a value of a subtype without breaking the correctness expected by the program.

The principle is traditionally discussed in object-oriented programming, where one class may inherit from another.

Rust does not have traditional class inheritance, but the principle remains important whenever we use traits, generics, or interchangeable implementations.

A type can satisfy a trait's method signatures and still violate the expectations of the code using it.

### 4.1 Implementing an interface is not enough

Consider a storage abstraction:

```rust
trait ItemStore {
    fn put(&mut self, key: String, value: String);

    fn get(&self, key: &str) -> Option<&str>;
}
```

A normal in-memory implementation might look like this:

```rust
use std::collections::HashMap;

struct MemoryStore {
    values: HashMap<String, String>,
}

impl ItemStore for MemoryStore {
    fn put(&mut self, key: String, value: String) {
        self.values.insert(key, value);
    }

    fn get(&self, key: &str) -> Option<&str> {
        self.values.get(key).map(String::as_str)
    }
}
```

Now imagine another implementation:

```rust
struct DiscardingStore;

impl ItemStore for DiscardingStore {
    fn put(&mut self, _key: String, _value: String) {
        // Intentionally discards everything.
    }

    fn get(&self, _key: &str) -> Option<&str> {
        None
    }
}
```

Both types implement `ItemStore`.

The compiler accepts both implementations because they provide the required methods with the correct signatures.

But are they interchangeable?

Suppose a caller expects that after successfully storing a value, it can retrieve that value:

```rust
fn save_and_verify<S: ItemStore>(
    store: &mut S,
) -> bool {
    store.put("user".into(), "Abhi".into());

    store.get("user") == Some("Abhi")
}
```

`MemoryStore` satisfies this expectation. `DiscardingStore` does not.

The second implementation may be useful in a specialized context, such as a test double for a component that intentionally ignores storage. But it cannot substitute for a store whose contract promises retrieval after insertion.

The problem is not the trait signature. The problem is the behavioural promise.

### 4.2 Contracts go beyond function signatures

A contract describes what callers can rely on.

For a storage abstraction, the contract might specify:

- whether a successful `put` makes the value immediately retrievable;
- whether values can be evicted;
- whether reads can return stale values;
- whether keys are case-sensitive;
- whether a failed write leaves the previous value unchanged;
- whether the implementation guarantees durability after a restart.

A Rust trait can express some requirements through types and return values, but it cannot automatically enforce every behavioural guarantee.

Documentation and tests are therefore important parts of the abstraction.

### 4.3 Preconditions, postconditions, and invariants

LSP becomes easier to reason about when we understand three contract concepts.

**Preconditions**

Conditions that must be true before an operation is called.

For example, a withdrawal operation might require a positive amount.

**Postconditions**

Conditions that must be true after an operation completes successfully.

For example, a successful withdrawal must reduce the account balance by exactly the requested amount.

**Invariants**

Conditions that must remain true throughout the lifetime of an object.

For example, an account balance must never become negative.

A substitutable implementation should preserve the guarantees expected by its callers.

It should not unexpectedly:

- require stronger preconditions;
- provide weaker postconditions;
- violate established invariants;
- change the meaning of an operation.

This is why behavioural compatibility matters more than merely matching method names and types.

### 4.4 A practical example: payment processing

Suppose we define a payment capability:

```rust
#[derive(Debug, PartialEq, Eq)]
enum PaymentError {
    Declined,
    Unavailable,
}

trait PaymentProcessor {
    fn charge(
        &mut self,
        amount_cents: u64,
    ) -> Result<(), PaymentError>;
}
```

A caller might rely on the following contract:

- a successful result means the requested amount was charged exactly once;
- a declined payment means the charge was not completed;
- an unavailable result means the processor could not confirm completion;
- zero-value payments are rejected.

Now imagine an implementation that returns `Ok(())` even when it has not charged anything.

It satisfies the Rust type system but violates the contract.

Another implementation might retry internally and accidentally charge twice. It also violates the expected behaviour.

The trait alone cannot prove that either implementation is correct.

We need tests and documentation that define the expected semantics.

### 4.5 Testing behavioural contracts

When multiple implementations promise the same behaviour, write tests around the shared contract.

For example, a test helper could exercise the expected store behaviour:

```rust
fn check_store_contract<S: ItemStore>(store: &mut S) {
    store.put("language".into(), "Rust".into());

    assert_eq!(
        store.get("language"),
        Some("Rust")
    );
}
```

Each implementation can be tested against the same helper.

This does not prove every possible property, but it helps prevent implementations from silently disagreeing about the meaning of the abstraction.

**LSP is about preserving caller expectations, not forcing every implementation to have identical internal behaviour.**

---

## 5. Interface Segregation Principle

The Interface Segregation Principle states that:

> Clients should not be forced to depend on interfaces they do not use.

In Rust, traits are often used to describe capabilities. If a trait contains too many unrelated capabilities, implementations and consumers can become unnecessarily coupled.

### 5.1 A large trait with unrelated responsibilities

Imagine an administrative service:

```rust
trait AdministrativeService {
    fn create_user(&mut self, name: &str);

    fn delete_user(&mut self, id: u64);

    fn export_audit_log(&self) -> String;

    fn send_notification(&self, message: &str);

    fn generate_report(&self) -> String;
}
```

Now consider an audit exporter.

It only needs:

```rust
fn export_audit_log(&self) -> String;
```

But if it depends on `AdministrativeService`, it also depends on user creation, deletion, notification, and report generation.

Those methods have nothing to do with its requirement.

This is unnecessary coupling.

It can also make implementations harder to maintain. A type that only needs to export audit logs may be forced to provide meaningless implementations of unrelated operations.

### 5.2 Split interfaces around capabilities

We can divide the large trait into smaller capabilities:

```rust
trait UserAdmin {
    fn create_user(&mut self, name: &str);

    fn delete_user(&mut self, id: u64);
}

trait AuditExport {
    fn export_audit_log(&self) -> String;
}

trait NotificationSender {
    fn send_notification(&self, message: &str);
}

trait ReportGenerator {
    fn generate_report(&self) -> String;
}
```

Now a consumer can depend on exactly what it needs:

```rust
fn export_audit<A: AuditExport>(service: &A) -> String {
    service.export_audit_log()
}
```

A type may implement several capabilities:

```rust
struct AdminService;

impl UserAdmin for AdminService {
    fn create_user(&mut self, _name: &str) {}

    fn delete_user(&mut self, _id: u64) {}
}

impl AuditExport for AdminService {
    fn export_audit_log(&self) -> String {
        "audit data".to_string()
    }
}
```

The capabilities are separated even though one concrete type provides both.

This is an important distinction: **interface segregation does not require one struct per trait.**

### 5.3 Smaller does not always mean better

It is possible to overapply ISP.

Imagine a trait with one method:

```rust
trait NameProvider {
    fn name(&self) -> &str;
}
```

A separate trait with one method is not automatically useful.

If two methods always represent one meaningful capability and change together, separating them may make the design harder to understand.

The goal is not to create the smallest possible interfaces.

The goal is to create interfaces that reflect meaningful capabilities and the needs of their consumers.

### 5.4 Interface segregation and Rust traits

Rust makes this principle natural because a type can implement multiple traits.

We can model capabilities independently:

```rust
trait Read {
    fn read(&self) -> String;
}

trait Write {
    fn write(&mut self, data: &str);
}
```

A read-only consumer can depend on `Read` without needing `Write`.

A type that supports both operations can implement both traits.

This is particularly useful for:

- storage systems;
- file abstractions;
- network clients;
- authentication and authorization;
- logging;
- serialization;
- plugin interfaces.

The design question is always the same:

**What does this particular consumer actually need?**

---

## 6. Dependency Inversion Principle

The Dependency Inversion Principle states that:

1. High-level modules should not depend on low-level modules. Both should depend on abstractions.
2. Abstractions should not depend on details. Details should depend on abstractions.

This principle concerns the direction of dependencies.

It is closely related to the dependency direction and information hiding discussed in Chapters 2 and 3.

### 6.1 A high-level service tied to a database

Imagine an invoice service that directly uses a PostgreSQL-specific implementation:

```rust
struct PostgresInvoiceRepository;

impl PostgresInvoiceRepository {
    fn save(&mut self, invoice_id: u64, total_cents: u64) {
        // PostgreSQL-specific persistence.
    }
}

struct InvoiceService {
    repository: PostgresInvoiceRepository,
}
```

The invoice service contains business policy, but it also knows which database implementation is being used.

This creates a dependency from high-level policy toward a low-level technical detail.

If the application changes its persistence mechanism, the invoice service may need to change as well.

That is unnecessary coupling.

### 6.2 Introduce an abstraction owned by the requirement

The invoice service does not really need PostgreSQL.

It needs the ability to save an invoice.

We can express that requirement as a trait:

```rust
trait InvoiceRepository {
    fn save(
        &mut self,
        invoice_id: u64,
        total_cents: u64,
    ) -> Result<(), String>;
}
```

The service depends on the capability:

```rust
struct InvoiceService<R> {
    repository: R,
}

impl<R: InvoiceRepository> InvoiceService<R> {
    fn new(repository: R) -> Self {
        Self { repository }
    }

    fn finalize_invoice(
        &mut self,
        invoice_id: u64,
        total_cents: u64,
    ) -> Result<(), String> {
        if total_cents == 0 {
            return Err("invoice is empty".into());
        }

        self.repository.save(invoice_id, total_cents)
    }
}
```

Now the service does not need to know whether the repository stores data in:

- PostgreSQL;
- SQLite;
- an in-memory collection;
- a remote service;
- a test fixture.

It depends only on the capability it requires.

### 6.3 Concrete implementations depend on the abstraction

An in-memory implementation could be:

```rust
use std::collections::HashMap;

struct MemoryInvoiceRepository {
    invoices: HashMap<u64, u64>,
}

impl InvoiceRepository for MemoryInvoiceRepository {
    fn save(
        &mut self,
        invoice_id: u64,
        total_cents: u64,
    ) -> Result<(), String> {
        self.invoices.insert(invoice_id, total_cents);

        Ok(())
    }
}
```

A database-backed implementation could provide the same capability using a completely different internal mechanism.

The high-level service remains unchanged.

The direction of dependency has changed:

- the service defines the capability it needs;
- concrete implementations satisfy that capability;
- the service does not import or depend on a specific storage implementation.

This is dependency inversion.

### 6.4 Dependency inversion is not the same as dependency injection

These terms are related, but they are not interchangeable.

**Dependency inversion** is a design principle. It concerns which abstractions and modules depend on one another.

**Dependency injection** is a technique for supplying a dependency to a component instead of having that component construct the dependency itself.

In the earlier example:

```rust
let repository = MemoryInvoiceRepository {
    invoices: HashMap::new(),
};

let mut service = InvoiceService::new(repository);
```

The repository is supplied to the service through its constructor.

That is dependency injection.

The service's reliance on the `InvoiceRepository` capability rather than a concrete database type is the dependency inversion part.

Dependency injection can help implement DIP, but using a dependency injection framework does not automatically produce a well-designed dependency structure.

### 6.5 Generics versus trait objects

The previous example uses a generic type:

```rust
struct InvoiceService<R> {
    repository: R,
}
```

This is a natural Rust approach when the concrete implementation is known at compile time.

Another option is a trait object:

```rust
struct InvoiceService {
    repository: Box<dyn InvoiceRepository>,
}
```

The two approaches provide different trade-offs.

| Generics | Trait objects |
|---|---|
| Concrete type known at compile time | Concrete type selected at runtime |
| Static dispatch | Dynamic dispatch |
| Usually allows more compiler optimization | Adds dynamic dispatch and indirection |
| Each concrete type can produce a specialized version | One type can hold different implementations behind the same interface |
| Useful for compile-time composition | Useful for runtime-selected implementations |

Neither is universally superior.

Choose based on the requirements of the system, not because one appears more abstract.

### 6.6 Do not introduce traits without a reason

Suppose a program has one small component:

```rust
struct FileName {
    value: String,
}
```

If there is no meaningful need for alternative implementations, introducing a trait just to abstract `FileName` may add complexity without providing flexibility.

A concrete dependency is not automatically a design failure.

DIP is most useful when a dependency crosses a meaningful boundary:

- business policy versus infrastructure;
- application logic versus external services;
- domain rules versus persistence;
- core behaviour versus optional integrations.

The abstraction should represent a real requirement.

---

## 7. How the five principles work together

SOLID principles are not isolated rules. They often reinforce one another.

Consider the invoice service from the previous example.

- **SRP:** The service owns invoice-finalization policy rather than also implementing database communication.
- **OCP:** A new repository implementation can be added without rewriting the service.
- **LSP:** Each repository implementation must honour the behavioural contract expected by the service.
- **ISP:** The repository abstraction exposes only the persistence capability the service needs.
- **DIP:** The high-level invoice policy depends on the repository abstraction rather than a concrete database.

The relationship can be summarized as:

| Principle | What it contributes |
|---|---|
| SRP | Coherent ownership of responsibilities |
| OCP | Controlled extension around stable behaviour |
| LSP | Behavioural compatibility between implementations |
| ISP | Focused dependencies for consumers |
| DIP | Stable dependency direction |

A focused interface makes it easier to define a meaningful contract. A meaningful contract makes substitution possible. Dependency inversion gives the high-level component control over the abstraction it needs. Separation of responsibilities reduces the amount of unrelated behaviour concentrated in one place.

Together, these ideas help create systems where changes remain localized.

---

## 8. SOLID in Rust: choosing the right mechanism

The five principles describe design goals. Rust provides several mechanisms for achieving them.

It is useful to understand that no single Rust feature represents a SOLID principle.

| Design requirement | Possible Rust mechanism |
|---|---|
| Protect invariants | Private fields, constructors, methods, newtypes |
| Separate responsibilities | Modules, structs, functions |
| Represent finite alternatives | Enums and exhaustive matching |
| Define shared capabilities | Traits |
| Support compile-time abstraction | Generics |
| Support runtime polymorphism | Trait objects |
| Control implementation visibility | Module privacy |
| Express resource relationships | Ownership, borrowing, smart pointers |
| Supply dependencies | Constructors and composition |

For example:

- SRP may lead to separating modules or types.
- OCP may lead to an enum, a trait, or simply a well-defined function boundary.
- LSP may require documentation and tests in addition to trait implementations.
- ISP may lead to several focused traits.
- DIP may lead to a generic parameter or trait object.

The important part is selecting a mechanism that solves the actual design problem.

### 8.1 A practical decision guide

Before introducing another abstraction, ask:

**Is there a genuine responsibility boundary?**

If two operations change for unrelated reasons, separating them may improve cohesion.

**Is this behaviour expected to vary?**

If the set of possibilities is fixed, an enum may be clearer than a trait. If independent implementations are expected, a trait may be appropriate.

**Do all implementations preserve the same promises?**

If not, they may not belong behind the same abstraction.

**Does the consumer need every method in this interface?**

If not, consider separating the capabilities.

**Does a high-level component know too much about infrastructure?**

If so, introduce an abstraction around the capability the high-level component actually requires.

**Will the abstraction make the system easier to understand?**

If it only adds indirection without isolating meaningful change, reconsider it.

---

## 9. Common mistakes

### 9.1 Treating SRP as one method per type

A type can contain several related methods and still have one coherent responsibility.

Splitting every method into a separate struct creates unnecessary indirection.

### 9.2 Creating abstractions for imaginary extensions

OCP does not require designing for every hypothetical future requirement.

Build extension points around plausible changes.

### 9.3 Confusing compilation with substitutability

A type implementing a trait only proves that it satisfies the compiler's structural requirements.

It does not prove that it honours the behavioural expectations of callers.

### 9.4 Making every trait extremely small

ISP is not a contest to produce the largest number of tiny traits.

Capabilities should be separated when doing so gives consumers a meaningful improvement.

### 9.5 Treating dependency injection as dependency inversion

Supplying a concrete database object through a constructor does not automatically invert the dependency.

The high-level component must depend on an appropriate abstraction, not merely receive its concrete dependency from somewhere else.

### 9.6 Assuming every concrete dependency is bad

Abstractions have costs. A stable, local implementation may not need an interface at all.

Use abstraction where it creates a meaningful boundary.

### 9.7 Applying object-oriented terminology mechanically to Rust

Rust has traits, generics, enums, ownership, and composition. These mechanisms do not map perfectly onto classes and inheritance.

Apply the underlying design reasoning rather than copying object-oriented structures into Rust.

---

## 10. Exercises

### Exercise 1: Identify responsibilities

Consider a service that:

- validates user input;
- writes records to a database;
- sends confirmation emails;
- generates PDF reports;
- records application logs.

Identify the different reasons this service might change.

Propose a separation of responsibilities. Explain why your proposed boundaries make sense.

### Exercise 2: Enum or trait?

Design a payment method abstraction for an application.

The application currently supports cash, card, and bank transfer.

Create two designs:

1. an enum-based design;
2. a trait-based design.

Compare how each design handles adding a new payment method. Explain which design you would choose if the set of methods were fixed and which you would choose if third parties could add new payment providers.

### Exercise 3: Test a behavioural contract

Create an `ItemStore` trait with `put` and `get` methods.

Implement it using:

- a `HashMap`;
- a vector of key-value pairs.

Write shared tests that verify both implementations follow the same contract.

Think about what should happen when a key is inserted more than once.

### Exercise 4: Apply interface segregation

A file service exposes these operations:

- read a file;
- write a file;
- delete a file;
- list a directory;
- monitor file changes.

Design focused traits for these capabilities.

Then identify which capabilities a read-only file viewer should depend on.

### Exercise 5: Apply dependency inversion

Create an invoice service that depends on an `InvoiceRepository` trait.

Implement the repository using an in-memory `HashMap`.

Write a test that verifies invoice-finalization rules without requiring a database.

### Exercise 6: Find the violation

A service depends on a trait called `Storage`, but one implementation silently ignores all write operations.

Which SOLID principle is most directly affected?

Explain why the implementation can compile while still being an invalid substitute for the expected storage behaviour.

### Exercise 7: Challenge the abstraction

Consider a program with one fixed implementation of a small configuration reader.

Would you introduce a trait for it?

Explain the trade-off between abstraction and unnecessary complexity. Identify what future requirement would make the trait worthwhile.

---

## 11. Chapter summary

SOLID provides a vocabulary for reasoning about recurring software design problems.

- **Single Responsibility Principle:** Organize components around coherent responsibilities and reasons to change.
- **Open/Closed Principle:** Make likely extensions possible without repeatedly modifying stable code.
- **Liskov Substitution Principle:** Ensure alternative implementations preserve the behavioural contracts expected by callers.
- **Interface Segregation Principle:** Keep interfaces focused on the capabilities their consumers actually need.
- **Dependency Inversion Principle:** Make high-level policy depend on stable abstractions rather than volatile implementation details.

In Rust, these principles can be expressed through modules, structs, enums, traits, generics, trait objects, and composition.

They do not demand that every type have a trait, every function be separated, or every possible extension be anticipated.

A good design is not the one with the most abstractions. It is the one in which responsibilities are clear, dependencies are intentional, and changes can be made without unnecessarily disturbing unrelated parts of the system.

The next chapter moves from these broad design principles toward a more specific subject: interfaces and dependency inversion in Rust. It will examine how traits, generic bounds, and dependency boundaries can be designed in greater detail.