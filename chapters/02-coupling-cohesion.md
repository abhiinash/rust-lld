# Chapter 2

# Coupling, Cohesion, and Separation of Concerns

## Learning objectives

By the end of this chapter, you should be able to:

- explain coupling and cohesion in practical software systems;
- recognise different forms of coupling and understand their consequences;
- distinguish strong cohesion from accidental grouping;
- identify responsibilities that should be separated and responsibilities that belong together;
- understand how separation of concerns relates to modularity and information hiding;
- use Rust's modules, types, traits, functions, and ownership model to create useful boundaries;
- evaluate whether an abstraction actually reduces coupling or merely moves complexity elsewhere;
- reason about dependency direction, change propagation, and testability.

---

## 1. The billing system that became difficult to change

Imagine a company operating an online billing platform.

Whenever a customer makes a purchase, the system must:

1. retrieve the customer's account;
2. retrieve the order;
3. calculate discounts;
4. calculate tax;
5. save the invoice;
6. send an email notification;
7. generate a billing report.

The first implementation is straightforward:

```rust
fn process_billing(customer_id: u64, order_id: u64) {
    // Retrieve customer from database.
    // Retrieve order from database.
    // Calculate discount.
    // Calculate tax.
    // Save invoice.
    // Send email.
    // Generate report.
}
```

This is only pseudocode, but it represents a common early design: one operation coordinates everything.

For a small application, this might be acceptable. The difficulty begins when the application grows.

The finance team changes the discount rules. The email team changes the notification provider. The database team migrates to a different storage system. The reporting team introduces a new export format.

Suddenly, changes that should be independent become entangled.

A programmer changing the email integration has to understand the billing calculation. A unit test for discount arithmetic needs database setup. A database migration causes unrelated tests to fail because the billing workflow is tightly connected to persistence.

The issue is not simply that the function is long.

The deeper issue is that the system has accumulated dependencies between decisions that do not need to change together.

To understand this problem, we need three concepts:

- coupling;
- cohesion;
- separation of concerns.

They are closely related, but they describe different aspects of a design.

---

## 2. Coupling: how much does one component know about another?

Coupling describes the dependencies and assumptions that connect components.

A component is coupled to another when its implementation, behavior, or correct use depends on something about that other component.

Consider:

```rust
use std::collections::HashMap;

struct Invoice {
    customer_id: u64,
    subtotal_cents: u64,
}

fn calculate_discount(
    invoice: &Invoice,
    rules: &HashMap<u64, u64>,
) -> u64 {
    let percent = rules
        .get(&invoice.customer_id)
        .copied()
        .unwrap_or(0);

    invoice.subtotal_cents * percent / 100
}
```

The calculation depends on a `HashMap<u64, u64>`.

It knows that discount rules are stored in a hash map, that customer IDs are used as keys, and that percentages are represented by integers.

Is this necessarily bad?

No.

If the function is deliberately designed for a hash map and the representation is stable, this may be a perfectly reasonable interface.

But consider another implementation:

```rust
struct DatabaseDiscounts {
    // Database connection and query configuration.
}

fn calculate_discount(
    invoice: &Invoice,
    discounts: &DatabaseDiscounts,
) -> u64 {
    // Query the database for the customer's discount.
    // Calculate the result.
    todo!()
}
```

Now the discount calculation depends on a database-specific component.

That dependency introduces several questions:

- Can the calculation be tested without a database?
- What happens if the database provider changes?
- Can discounts be loaded from a configuration file instead?
- Can the same calculation be reused in a batch-processing application?
- Does the calculation need to know where discount information comes from?

The calculation itself needs a discount percentage. It does not inherently need a database.

That distinction is the beginning of coupling analysis.

### Coupling is not inherently bad

A program with no dependencies would have no useful way to communicate or collaborate.

A payment service must depend on some representation of a payment. A renderer must depend on the data it renders. A repository must depend on the data it stores.

The objective is not to eliminate coupling.

The objective is to make dependencies:

- necessary;
- explicit;
- limited to the information a component actually needs;
- stable enough that unrelated changes do not propagate unnecessarily.

A useful way to think about coupling is:

**How much must one component know about another component in order to use it correctly?**

The more unnecessary knowledge a component carries, the more likely a change in one place will disturb another.

---

## 3. Recognising different forms of coupling

There are several ways components can become coupled. The categories below are useful diagnostic tools, not a universally fixed or exhaustive classification.

### 3.1 Data coupling

Data coupling occurs when one component depends on another through data passed across an interface.

For example:

```rust
struct Customer {
    id: u64,
    name: String,
    email: String,
    internal_notes: String,
    credit_limit_cents: u64,
}

fn generate_greeting(customer: &Customer) -> String {
    format!("Hello, {}!", customer.name)
}
```

The greeting function only needs the customer's name, but its interface accepts the entire `Customer`.

This is not automatically a defect. Passing a reference to a well-defined domain object can be a natural design.

However, the function is now coupled to the `Customer` type and its public interface. If that type becomes difficult to construct, or if the greeting component is moved into a separate crate, the dependency may be unnecessarily broad.

A narrower interface could be:

```rust
fn generate_greeting(customer_name: &str) -> String {
    format!("Hello, {customer_name}!")
}
```

Now the function depends only on the information it requires.

**Trade-off:** narrower interfaces can reduce coupling, but they can also produce excessive parameter lists or obscure the domain relationship. Do not split every field into a separate parameter merely to claim that coupling has been reduced.

### 3.2 Stamp coupling

Stamp coupling occurs when a component receives a larger composite structure even though it uses only a portion of it.

The `Customer` example illustrates this.

The function receives a complete customer record but uses only the name. The whole structure becomes part of the function's dependency surface.

This matters particularly when the structure is large, frequently changing, or owned by another subsystem.

A small stable value object or a narrow interface can help.

### 3.3 Control coupling

Control coupling occurs when one component passes information that determines the internal control flow of another component.

For example:

```rust
fn generate_report(
    include_tax: bool,
    include_customer_details: bool,
    include_internal_notes: bool,
) {
    // Many conditional branches based on these flags.
}
```

The caller must know how these flags influence the report generator.

As the number of flags increases, the number of possible combinations grows. With three independent boolean flags, there are already eight possible combinations.

Some combinations may be invalid or meaningless.

A more explicit model might be:

```rust
enum ReportFormat {
    Summary,
    Detailed,
    Internal,
}
```

Now the supported report modes are represented as named alternatives rather than a collection of independent switches.

This is not always the right replacement. If the options genuinely are independent, a configuration structure may be clearer. The important point is to make the supported behavior explicit.

### 3.4 Common or shared-state coupling

Shared-state coupling occurs when multiple components depend on the same mutable state.

For example:

```rust
use std::sync::{Arc, Mutex};

struct SharedBillingState {
    total_cents: u64,
    processed_invoices: u64,
}

type BillingState = Arc<Mutex<SharedBillingState>>;
```

If several unrelated components can modify this state, understanding one component's behavior may require understanding every other component that can access it.

Potential problems include:

- unexpected modifications;
- lock contention;
- difficult-to-reproduce bugs;
- hidden ordering assumptions;
- complicated tests;
- unclear ownership of state transitions.

Shared state is often necessary. A billing system may genuinely need to maintain aggregate totals.

The design question is who is allowed to mutate it and under what rules.

A useful approach is to give one component responsibility for maintaining an invariant and expose operations rather than unrestricted mutable access.

### 3.5 Temporal coupling

Temporal coupling occurs when operations must happen in a particular order for the system to work correctly, but that ordering requirement is not sufficiently visible in the interface.

Consider:

```rust
struct InvoiceBuilder {
    customer_id: Option<u64>,
    subtotal_cents: Option<u64>,
}

impl InvoiceBuilder {
    fn new() -> Self {
        Self {
            customer_id: None,
            subtotal_cents: None,
        }
    }

    fn set_customer(&mut self, id: u64) {
        self.customer_id = Some(id);
    }

    fn set_subtotal(&mut self, cents: u64) {
        self.subtotal_cents = Some(cents);
    }

    fn save(&self) {
        // Assumes both fields were set.
    }
}
```

The caller must remember to call both setter methods before calling `save`.

The object permits an incomplete state, and the required order is mostly a convention.

The problem is not that method calls have an order. Almost all programs have execution order.

The problem is that the interface does not adequately express the required sequence.

Possible improvements include:

- validating the state before saving;
- using a constructor that requires all mandatory values;
- using a builder that returns an error when incomplete;
- using typestate when the construction sequence is important enough to justify compile-time enforcement.

Typestate is explored in Chapter 49.

### 3.6 Convention coupling

Convention coupling occurs when components communicate through implicit rules rather than explicit types or interfaces.

For example:

```rust
fn process_status(status: u8) {
    match status {
        1 => println!("Pending"),
        2 => println!("Approved"),
        3 => println!("Rejected"),
        _ => println!("Unknown"),
    }
}
```

The numbers have meanings that exist only through convention.

Another component must know that `2` means approved. If one component uses `2` for approved and another uses `2` for rejected, the system becomes inconsistent.

An enum expresses the alternatives directly:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum PaymentStatus {
    Pending,
    Approved,
    Rejected,
}

fn process_status(status: PaymentStatus) {
    match status {
        PaymentStatus::Pending => println!("Pending"),
        PaymentStatus::Approved => println!("Approved"),
        PaymentStatus::Rejected => println!("Rejected"),
    }
}
```

Now the compiler helps ensure that callers use the intended alternatives.

### 3.7 Implementation coupling

Implementation coupling occurs when one component relies on the internal details of another rather than relying on a stable contract.

Imagine a report generator directly accessing a repository's internal database connection, SQL query strings, and row representation.

A database migration can now affect the report generator even if the report's actual requirements have not changed.

This is precisely the kind of dependency that information hiding attempts to prevent.

The caller should depend on the repository's supported operations, not on how those operations are implemented.

---

## 4. Cohesion: why do these elements belong together?

Coupling examines dependencies between components.

Cohesion examines the relationship between the responsibilities inside a component.

A cohesive component contains elements that contribute to a common purpose.

Consider a module:

```rust
mod billing {
    fn calculate_tax() {}
    fn apply_discount() {}
    fn validate_invoice() {}
    fn calculate_total() {}
}
```

These functions are related to billing.

Now consider:

```rust
mod utilities {
    fn calculate_tax() {}
    fn resize_image() {}
    fn send_email() {}
    fn parse_csv() {}
}
```

All these functions may be useful throughout the application, but they do not necessarily belong together.

The difference is not the number of functions.

It is the relationship between the responsibilities.

### Functional cohesion

Functional cohesion is generally the strongest form of cohesion in traditional classifications.

A component has functional cohesion when its elements work together to perform one well-defined task.

For example:

```rust
struct InvoiceLine {
    quantity: u32,
    unit_price_cents: u64,
}

fn calculate_line_total(line: &InvoiceLine) -> Option<u64> {
    u64::from(line.quantity).checked_mul(line.unit_price_cents)
}
```

The function has one clear responsibility: calculate the line total.

Its input, operation, and result all support that purpose.

A focused component is usually easier to understand, test, and reuse.

### Sequential cohesion

Sequential cohesion occurs when the output of one operation becomes the input to another operation within a component.

For example, an import pipeline might:

1. parse a CSV row;
2. validate the parsed record;
3. convert it into a domain object.

These steps are related through the data flow.

Sequential cohesion can be appropriate because the operations form a meaningful transformation.

However, a long pipeline can still contain responsibilities that should be independently replaceable or tested.

### Communicational cohesion

Communicational cohesion occurs when multiple operations are grouped because they operate on the same data.

For example, a customer module might contain operations to:

- change a customer's email;
- update a customer's address;
- retrieve a customer's profile.

These operations are related to the customer domain and may reasonably belong together.

The important question is whether the shared data represents a meaningful domain boundary or merely provides a convenient reason to group unrelated functions.

### Temporal cohesion

Temporal cohesion occurs when operations are grouped because they happen at the same time.

For example, an application startup function might:

- load configuration;
- initialise logging;
- establish database connections;
- register background workers.

These operations happen during startup, but they do not necessarily share one long-term responsibility.

A startup coordinator may legitimately invoke them together. That does not mean all their implementations should live in one module.

### Logical cohesion

Logical cohesion occurs when operations are grouped because they belong to the same broad category, even though their actual purposes differ.

For example:

```rust
mod file_operations {
    fn read_file() {}
    fn write_file() {}
    fn compress_file() {}
    fn calculate_file_hash() {}
}
```

These operations all concern files, but they may have different responsibilities and reasons to change.

A module organised around file-related functionality might still be reasonable. The problem appears when the category becomes so broad that the module turns into a dumping ground.

### Coincidental cohesion

Coincidental cohesion is a weak form of cohesion.

Elements are grouped together without a meaningful relationship, often because they happen to be convenient to place in the same location.

For example, a module named `misc` or `helpers` may eventually contain unrelated operations simply because no one knows where else to put them.

Not every utility module is bad. A collection of small, genuinely related utilities can be useful.

But if the only explanation for why two operations belong together is that they were both available when the module was created, the boundary deserves reconsideration.

### A practical cohesion comparison

| Cohesion type | Why elements are grouped | General assessment |
|---|---|---|
| Functional | One well-defined responsibility | Strong |
| Sequential | One operation feeds another | Often useful |
| Communicational | Operations work on related data | Often useful |
| Temporal | Operations happen at the same time | Context-dependent |
| Logical | Operations belong to a broad category | Often weak |
| Coincidental | No meaningful relationship | Weak |

These categories come from traditional software engineering classifications. They are useful for learning and diagnosis, but real modules do not always fit neatly into one category.

A module can contain a mixture of relationships.

The practical question is whether its contents form a coherent unit that can be understood and changed together.

---

## 5. Separation of concerns: give different decisions different places to live

Separation of concerns is the practice of organising a system so that different responsibilities, decisions, or aspects of behavior can be understood and changed without unnecessarily disturbing one another.

A concern is an aspect of the system that deserves separate consideration.

Examples include:

- business rules;
- data persistence;
- user-interface presentation;
- network communication;
- authentication;
- logging;
- configuration;
- error reporting.

These concerns may interact, but they should not become entangled without a reason.

Consider an order-processing workflow:

```text
Receive request
    |
    v
Validate order
    |
    v
Calculate price
    |
    v
Save order
    |
    v
Send notification
    |
    v
Return response
```

This is a sequence of operations.

But it does not mean that all six responsibilities should be implemented inside one component.

The validation rules may change independently of the notification provider. The pricing policy may change independently of the database. The response format may change independently of the domain model.

A useful design separates those decisions while allowing a workflow component to coordinate them.

### Separation of concerns is not the same as splitting everything

Suppose we have:

```rust
fn calculate_total() -> u64 {
    // ...
}

fn calculate_tax() -> u64 {
    // ...
}

fn calculate_discount() -> u64 {
    // ...
}

fn calculate_subtotal() -> u64 {
    // ...
}
```

These functions are separate, but that does not prove that the design is good.

If they are always used together, share the same domain rules, and form one cohesive pricing responsibility, grouping them in a pricing module may make the design clearer.

Separation of concerns is about separating different responsibilities, not maximising the number of files.

Likewise, a single module may contain several related functions without violating separation of concerns.

### A concern is not necessarily a module

A concern is a design concept. A module is one implementation mechanism for organising code.

A single concern may span multiple modules. A single module may contain multiple closely related concerns.

For example, a database adapter may contain:

- connection management;
- query execution;
- row conversion;
- transaction handling.

These are distinct implementation details, but they may belong together because they collectively implement the persistence boundary.

The right decomposition depends on the relationships between the decisions, not on a rule that every noun deserves a file.

---

## 6. Information hiding: protect decisions that may change

Separation of concerns becomes especially powerful when combined with information hiding.

Information hiding is the practice of keeping a design decision or implementation detail inside a module and exposing only the interface that other components need.

David Parnas developed this idea in his influential 1972 paper, *On the Criteria To Be Used in Decomposing Systems into Modules*.

His central insight was that modules should not simply mirror the sequence of steps in a program.

Instead, a module should hide a difficult or likely-to-change design decision from the rest of the system.

Consider a repository.

The rest of the application may need to save and retrieve invoices. It does not necessarily need to know:

- whether the data is stored in PostgreSQL;
- which SQL query is used;
- how database rows are mapped;
- whether a connection pool is used;
- how transactions are implemented.

The repository interface can hide those decisions.

```rust
struct Invoice {
    id: u64,
    customer_id: u64,
    total_cents: u64,
}

trait InvoiceRepository {
    fn save(&self, invoice: &Invoice) -> Result<(), RepositoryError>;

    fn find(
        &self,
        id: u64,
    ) -> Result<Option<Invoice>, RepositoryError>;
}

#[derive(Debug)]
enum RepositoryError {
    ConnectionFailed,
    QueryFailed,
}
```

A workflow can depend on the repository contract:

```rust
fn store_invoice(
    repository: &impl InvoiceRepository,
    invoice: &Invoice,
) -> Result<(), RepositoryError> {
    repository.save(invoice)
}
```

The workflow does not know whether the repository uses:

- PostgreSQL;
- SQLite;
- an in-memory map;
- a remote service;
- a test double.

That implementation detail is hidden behind the interface.

### Why this matters

Imagine that the company changes its database provider.

If the application depends directly on SQL queries and database-specific types everywhere, the migration can become widespread.

If persistence details are isolated behind a stable boundary, the implementation can change while the rest of the application continues using the same contract.

This is the relationship:

1. Information hiding isolates volatile decisions.
2. Separation of concerns keeps different decisions from becoming entangled.
3. Cohesion helps determine which responsibilities belong together.
4. Coupling helps evaluate the dependencies between those responsibilities.

These concepts reinforce one another.

### Information hiding is more than private fields

A private field is one language-level mechanism for hiding implementation details.

But information hiding is a broader design principle.

A module may expose public methods while hiding:

- its internal data structures;
- its algorithms;
- its storage strategy;
- its synchronization mechanism;
- its resource-management strategy.

The goal is not to hide everything. It is to reveal only what callers need to use the component correctly.

---

## 7. Dependency direction: which component should know about which?

Consider a billing workflow that directly depends on a specific email provider:

```rust
struct SmtpClient;

impl SmtpClient {
    fn send(&self, recipient: &str, message: &str) {
        // Send using an SMTP provider.
    }
}

struct BillingService {
    mailer: SmtpClient,
}
```

The billing service now depends on the concrete SMTP implementation.

If the application moves to a webhook-based notification service, the billing service's structure may need to change.

But does billing actually need to know that notifications are sent through SMTP?

Usually not.

It needs to request that a notification be sent.

We can express this through a trait:

```rust
trait PaymentNotifier {
    fn payment_confirmed(
        &self,
        event: &PaymentConfirmed,
    ) -> Result<(), NotificationError>;
}

struct PaymentConfirmed {
    payment_id: u64,
    customer_id: u64,
    amount_cents: u64,
}

#[derive(Debug)]
enum NotificationError {
    DeliveryFailed,
}
```

A concrete implementation can provide terminal notifications:

```rust
struct TerminalNotifier;

impl PaymentNotifier for TerminalNotifier {
    fn payment_confirmed(
        &self,
        event: &PaymentConfirmed,
    ) -> Result<(), NotificationError> {
        println!(
            "Payment {} confirmed for customer {}: {} cents",
            event.payment_id,
            event.customer_id,
            event.amount_cents,
        );

        Ok(())
    }
}
```

The billing workflow can depend on the behavior it requires:

```rust
fn notify_payment<P: PaymentNotifier>(
    notifier: &P,
    event: &PaymentConfirmed,
) -> Result<(), NotificationError> {
    notifier.payment_confirmed(event)
}
```

Now the workflow depends on a notification contract rather than a particular provider.

This does not eliminate the dependency. It changes what the workflow depends on.

That distinction is important.

The workflow still knows that a notification must be sent. It no longer needs to know how that notification is delivered.

### The dependency inversion connection

This idea leads toward the Dependency Inversion Principle, which is studied in Chapter 5.

The principle encourages high-level policy to avoid depending directly on low-level implementation details. Both can depend on abstractions that represent the required behavior.

However, introducing a trait is not automatically dependency inversion.

If a trait simply reproduces every method of a concrete database client and remains tightly coupled to its implementation, the boundary may not provide meaningful independence.

A good abstraction expresses what the caller needs, not everything the implementation happens to offer.

---

## 8. A Rust example: redesigning the billing boundary

Let's now develop a small billing example that demonstrates these ideas together.

The objective is not to build a complete billing platform. It is to show how we can isolate the calculation from discount storage and presentation.

### Step 1: define the domain values

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Invoice {
    customer_id: u64,
    subtotal_cents: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct MoneyCents(u64);
```

The `MoneyCents` newtype makes the unit explicit.

It prevents us from casually treating every `u64` as an amount of money.

### Step 2: define the discount lookup behavior

The billing calculation needs a percentage for a customer.

It does not inherently need a hash map or a database.

```rust
trait DiscountLookup {
    fn percent_for(
        &self,
        customer_id: u64,
    ) -> Option<u32>;
}
```

The method returns `Option<u32>` because a missing discount rule is different from a rule that explicitly grants zero discount.

We can decide that a missing rule means no discount at the calculation boundary.

### Step 3: implement the lookup using a hash map

```rust
use std::collections::HashMap;

struct MapDiscounts {
    rules: HashMap<u64, u32>,
}

impl DiscountLookup for MapDiscounts {
    fn percent_for(
        &self,
        customer_id: u64,
    ) -> Option<u32> {
        self.rules.get(&customer_id).copied()
    }
}
```

The hash map is now one implementation of the lookup behavior.

A database-backed implementation could later implement the same trait.

### Step 4: calculate the discounted total

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
enum DiscountError {
    PercentageOutOfRange(u32),
    ArithmeticOverflow,
}

fn discounted_total(
    invoice: &Invoice,
    discounts: &impl DiscountLookup,
) -> Result<MoneyCents, DiscountError> {
    let percent = discounts
        .percent_for(invoice.customer_id)
        .unwrap_or(0);

    if percent > 100 {
        return Err(DiscountError::PercentageOutOfRange(percent));
    }

    let discount = u128::from(invoice.subtotal_cents)
        .checked_mul(u128::from(percent))
        .ok_or(DiscountError::ArithmeticOverflow)?
        / 100;

    let discount = u64::try_from(discount)
        .map_err(|_| DiscountError::ArithmeticOverflow)?;

    let total = invoice.subtotal_cents
        .checked_sub(discount)
        .ok_or(DiscountError::ArithmeticOverflow)?;

    Ok(MoneyCents(total))
}
```

Why use `u128` for the intermediate multiplication?

Even if the final amount is stored in `u64`, multiplying a large amount by a percentage can overflow `u64` before division occurs.

Using a wider intermediate type reduces that risk. We still use checked arithmetic and explicitly convert the result back to the intended representation.

For a production financial system, rounding policy, currency precision, taxes, and maximum supported values would need explicit domain decisions. This example uses whole percentage discounts and integer minor units to keep the focus on design.

### Step 5: write a test without a database

```rust
#[cfg(test)]
mod tests {
    use super::*;

    struct FixedDiscount(u32);

    impl DiscountLookup for FixedDiscount {
        fn percent_for(&self, _customer_id: u64) -> Option<u32> {
            Some(self.0)
        }
    }

    #[test]
    fn applies_customer_discount() {
        let invoice = Invoice {
            customer_id: 7,
            subtotal_cents: 10_000,
        };

        let discounts = FixedDiscount(15);

        let result = discounted_total(&invoice, &discounts);

        assert_eq!(result, Ok(MoneyCents(8_500)));
    }

    #[test]
    fn rejects_discount_above_one_hundred_percent() {
        let invoice = Invoice {
            customer_id: 7,
            subtotal_cents: 10_000,
        };

        let discounts = FixedDiscount(120);

        let result = discounted_total(&invoice, &discounts);

        assert_eq!(
            result,
            Err(DiscountError::PercentageOutOfRange(120))
        );
    }
}
```

The test uses a small in-memory implementation.

It does not need a database, a network connection, or an external service.

This is one practical benefit of reducing unnecessary coupling.

### What did we achieve?

The responsibilities are now clearer:

| Component | Responsibility |
|---|---|
| `Invoice` | Represents invoice data |
| `MoneyCents` | Represents a monetary amount in minor units |
| `DiscountLookup` | Defines the required discount lookup behavior |
| `MapDiscounts` | Provides a hash-map implementation |
| `discounted_total` | Applies and validates the discount calculation |

The calculation does not know where discount data comes from.

The lookup implementation does not need to know how the final amount is displayed.

The test can substitute a small implementation without starting external infrastructure.

This is not necessarily the only correct design. For a tiny program, a `HashMap` parameter may be simpler than a trait.

The trait becomes more valuable when the lookup behavior has multiple implementations or when isolating the calculation from storage is an important architectural boundary.

---

## 9. Modules: turning conceptual boundaries into Rust code

Rust modules provide a way to group related functionality, control visibility, and hide implementation details.

A possible library layout for the billing example might be:

```text
src/
├── lib.rs
├── domain/
│   ├── mod.rs
│   └── invoice.rs
├── pricing/
│   ├── mod.rs
│   └── discount.rs
├── persistence/
│   ├── mod.rs
│   └── invoice_repository.rs
└── notification/
    ├── mod.rs
    └── notifier.rs
```

This is only one possible organisation. A small application might not need this many files.

The important point is that modules can reflect meaningful boundaries.

For example, a module can expose a public operation while keeping its internal implementation private.

```rust
mod pricing {
    fn validate_percentage(percent: u32) -> bool {
        percent <= 100
    }

    pub fn calculate_discount(
        subtotal_cents: u64,
        percent: u32,
    ) -> Option<u64> {
        if !validate_percentage(percent) {
            return None;
        }

        let discount = u128::from(subtotal_cents)
            .checked_mul(u128::from(percent))?
            / 100;

        u64::try_from(discount).ok()
    }
}
```

The validation helper is private to the module.

External code can use `calculate_discount` without needing to know how the module validates percentages.

This is an example of implementation hiding through Rust's visibility system.

### Why not make everything public?

A public item becomes part of the interface other code may depend upon.

Once external code starts using it, changing or removing it can become a compatibility problem.

Keeping implementation details private gives the module freedom to change those details without requiring callers to change.

This is particularly important for libraries and long-lived projects.

Rust's module system is covered in detail in *The Rust Programming Language*, Chapter 7. Chapter 3 of this textbook will examine encapsulation and abstraction more directly.

---

## 10. The danger of over-abstraction

After learning about coupling and cohesion, it is tempting to create a trait for every dependency and a module for every responsibility.

That is not the objective.

Consider this function:

```rust
fn add(a: u64, b: u64) -> u64 {
    a + b
}
```

We could create a trait:

```rust
trait AdditionService {
    fn add(&self, a: u64, b: u64) -> u64;
}
```

Then implement it:

```rust
struct DefaultAdditionService;

impl AdditionService for DefaultAdditionService {
    fn add(&self, a: u64, b: u64) -> u64 {
        a + b
    }
}
```

Unless there is a genuine need to substitute the addition behavior, the abstraction adds indirection without meaningful benefit.

The same problem can occur with modules.

A module containing one trivial function is not automatically a better design than keeping that function near the code that uses it.

### The abstraction cost

Every abstraction introduces some combination of:

- additional concepts;
- additional types;
- more navigation;
- more interfaces to maintain;
- more decisions about ownership and lifetime;
- possible indirection at runtime or compile time.

The abstraction is worthwhile when the benefit outweighs those costs.

A useful principle:

**Do not abstract because a dependency exists. Abstract when the dependency needs a meaningful boundary.**

### When a concrete dependency is better

Suppose a command-line application has one configuration parser and one implementation.

If the parser is small, stable, and only used in one place, a concrete function may be entirely appropriate.

A trait becomes more valuable if:

- several parsers must be interchangeable;
- the caller should not know which implementation is used;
- a test needs to substitute the behavior;
- the implementation is expected to change independently;
- the abstraction represents a meaningful domain or architectural boundary.

The number of implementations is not the only criterion. A single implementation can still justify an interface when the boundary itself is important. But the justification should be real, not speculative.

---

## 11. Coupling and cohesion are related, but not opposites

It is common to hear the advice:

> Aim for low coupling and high cohesion.

This is useful, but it can be misunderstood.

Low coupling does not mean components should know nothing about one another.

High cohesion does not mean a module should contain only one function.

Imagine a payment module containing:

- payment validation;
- payment state transitions;
- payment amount calculations;
- payment-related domain errors.

These operations may be strongly cohesive because they support the payment domain and share important invariants.

They may also be coupled to one another in useful ways.

For example, payment state transitions must know the valid payment states.

That dependency is necessary.

Now imagine the same module also contains:

- HTML templates;
- SMTP configuration;
- CSV formatting;
- database connection-pool management.

These may be related to the payment workflow, but they represent different technical and operational concerns.

Their inclusion may cause unrelated changes to propagate into the payment domain.

A useful design often has:

- strong internal relationships between elements that belong together;
- narrow and intentional interfaces between different components;
- dependencies that point toward stable contracts rather than volatile implementation details.

This is the balance we are trying to achieve.

---

## 12. A practical refactoring method

When a component becomes difficult to maintain, do not immediately split it into many modules.

First understand its responsibilities and dependencies.

### Step 1: identify the reasons for change

Ask what kinds of requirements could modify this component.

For a billing service:

- tax rules;
- discount policies;
- database provider;
- email provider;
- invoice format;
- reporting requirements.

### Step 2: identify the decisions it owns

Determine which decisions are genuinely part of its responsibility.

For example:

- pricing owns the calculation rules;
- persistence owns storage details;
- rendering owns output representation;
- notification owns delivery mechanics.

### Step 3: identify the dependencies

List the external information and behavior it needs.

Does pricing need a database connection, or does it need a discount percentage?

Does rendering need a customer repository, or does it need invoice data?

### Step 4: find the smallest useful interface

Do not expose an entire subsystem when a smaller behavior is sufficient.

A function might need only a `&str`, a value object, or a trait method.

### Step 5: separate volatile implementation details

Move details likely to change independently behind a suitable boundary.

Examples include:

- database-specific queries;
- external API clients;
- file formats;
- notification providers;
- algorithms that are genuinely interchangeable.

### Step 6: preserve necessary relationships

Do not break apart operations that must maintain a shared invariant.

For example, payment validation and payment state transitions may belong together even if they are implemented by separate functions.

### Step 7: test the boundaries

Test domain logic independently where possible.

Test adapters against their own behavior.

Test integration points to ensure the components collaborate correctly.

A boundary that cannot be tested independently may still be valid, but it deserves examination.

---

## 13. A design review checklist

Before creating a new module, trait, or abstraction, ask the following.

### Coupling

- Does this component depend on implementation details it does not need?
- Does it require a large data structure when it only needs a small part?
- Are there hidden ordering requirements?
- Is mutable state shared too broadly?
- Are conventions represented explicitly in types?
- Would changing one implementation force unrelated components to change?

### Cohesion

- Do the elements in this module support one coherent responsibility?
- Do they share important domain rules or invariants?
- Do they tend to change together?
- Is the module merely a collection of unrelated utilities?
- Would moving one operation make the design clearer?

### Separation of concerns

- Are business rules mixed with infrastructure?
- Are calculations mixed with presentation?
- Are external protocols leaking into domain types?
- Can important behavior be tested without unrelated services?
- Are likely-to-change decisions hidden behind stable interfaces?

### Abstraction

- Does the abstraction express a real requirement?
- Is it smaller than the concrete implementation it hides?
- Does it simplify the caller's responsibility?
- Is the additional complexity justified?
- Would a plain function or enum be sufficient?

These questions should guide refactoring, not become a rigid scoring system.

---

## 14. Common mistakes

### Mistake 1: treating all coupling as bad

Dependencies are necessary. A domain service must depend on the domain data it operates on.

The goal is to remove unnecessary dependencies, not every dependency.

### Mistake 2: confusing cohesion with having one function per module

A cohesive module can contain many functions if they contribute to one responsibility.

Splitting every operation can make the system harder to navigate.

### Mistake 3: grouping everything by execution order

Operations that happen one after another do not necessarily belong in the same module.

A workflow coordinator may call validation, pricing, persistence, and notification components without owning their implementation details.

### Mistake 4: using traits for every dependency

A trait should represent a meaningful contract. Creating one merely to hide a concrete type may add complexity without reducing meaningful coupling.

### Mistake 5: making domain logic depend on infrastructure

Business rules should not need to know about SMTP clients, database connection pools, or HTTP request objects unless the domain genuinely includes those concepts.

### Mistake 6: assuming module boundaries automatically create good architecture

A project can have dozens of modules and still have strong coupling if they expose unstable details or depend on one another in the wrong ways.

File organisation is not a substitute for design reasoning.

### Mistake 7: confusing separation of concerns with complete independence

Components still need to collaborate. A billing workflow must coordinate pricing and persistence.

The objective is controlled collaboration through clear contracts.

### Mistake 8: creating speculative flexibility

Do not introduce a plugin system, generic repository framework, or elaborate trait hierarchy just because future requirements might need one.

Build the smallest design that handles the real problem while leaving reasonable room for evolution.

---

## 15. Exercises

### Exercise 1 — Identify coupling

Consider a function that:

- receives an HTTP request;
- reads a database record;
- calculates a discount;
- sends an email;
- returns a JSON response.

Identify the dependencies involved.

Classify the coupling where appropriate and explain which dependencies are necessary.

### Exercise 2 — Diagnose cohesion

A module contains:

- `calculate_tax`;
- `calculate_discount`;
- `render_html`;
- `send_email`;
- `validate_invoice`;
- `save_invoice`.

Which operations naturally belong together?

Propose a module organisation and justify it. There is no requirement to create one module per function.

### Exercise 3 — Reduce stamp coupling

A function accepts a complete `Customer` structure but uses only the customer's email address.

Propose at least two alternative interfaces.

Explain the trade-offs between passing a `&str`, a smaller domain type, or the complete `Customer`.

### Exercise 4 — Find temporal coupling

Consider an API that requires callers to:

1. initialise a connection;
2. authenticate;
3. select a database;
4. execute a query.

Which steps depend on earlier steps?

How could the API make invalid ordering harder to express?

### Exercise 5 — Replace convention coupling

A system represents order status using integer values:

- `0` means pending;
- `1` means processing;
- `2` means shipped;
- `3` means cancelled.

Replace this representation with a Rust type.

Explain how the change improves communication between components.

### Exercise 6 — Design a discount boundary

Create a discount calculation that can obtain discount information from either:

- an in-memory hash map;
- a database-backed implementation.

The calculation must not know which storage mechanism is used.

Write tests that exercise the calculation without requiring a database.

### Exercise 7 — Evaluate an abstraction

A program has one implementation of a `FileReader` trait.

The trait has one method, `read_file`, and is used by one component.

Would you keep the trait, replace it with a concrete type, or retain it for another reason?

Explain what additional context would affect your decision.

### Exercise 8 — Analyse a real project

Choose a project you have built or studied.

Identify:

- three examples of coupling;
- two examples of weak cohesion;
- one concern that should be separated;
- one boundary that should remain together.

Explain the changes you would make and the problems those changes would solve.

---

## 16. Chapter summary

Coupling, cohesion, and separation of concerns help us evaluate the internal structure of software.

**Coupling** describes dependencies and assumptions between components. Unnecessary coupling makes independent changes propagate through a system.

**Cohesion** describes how strongly the responsibilities inside a component belong together. Strong cohesion makes a component easier to understand because its elements support a common purpose.

**Separation of concerns** organises different decisions and responsibilities so that they can be understood, tested, and changed without unnecessary interference.

**Information hiding** protects implementation decisions behind interfaces. It allows a component's internal design to evolve without forcing every caller to change.

In Rust, these ideas can be expressed using:

- functions with focused responsibilities;
- modules with controlled visibility;
- structs and enums that represent domain concepts;
- traits that describe required behavior;
- ownership and borrowing that make data access explicit;
- tests that isolate domain logic from infrastructure.

The central lesson is not to create the smallest possible components or the largest possible abstractions.

It is to make the relationships between components intentional.

A well-designed system allows related responsibilities to work together while preventing unrelated decisions from becoming unnecessarily dependent on one another.

**Low coupling and high cohesion are not goals to maximise blindly. They are qualities that help us control the cost of change.**

## Further reading

1. David L. Parnas, [“On the Criteria To Be Used in Decomposing Systems into Modules”](https://doi.org/10.1145/361598.361623), *Communications of the ACM*, 1972. A foundational paper on information hiding and modular decomposition.
2. David L. Parnas, Paul C. Clements, and David M. Weiss, [“The Modular Structure of Complex Systems”](https://doi.org/10.1109/MC.1985.1663531), *IEEE Transactions on Software Engineering*, 1985. Further discussion of modularity and system structure.
3. [The Rust Programming Language — Packages, Crates, and Modules](https://doc.rust-lang.org/book/ch07-00-managing-growing-projects-with-packages-crates-and-modules.html). Official guidance on organising growing Rust projects.
4. [The Rust Reference — Visibility and Privacy](https://doc.rust-lang.org/reference/visibility-and-privacy.html). The precise rules governing Rust's visibility system.
5. John Ousterhout, *A Philosophy of Software Design*. Useful discussion of module depth, complexity, and information hiding.

## What comes next

Chapter 3 examines **Encapsulation and Abstraction**.

This chapter focused on relationships between components: how they depend on one another, why their responsibilities belong together, and how concerns should be separated.

The next chapter looks more closely at the boundaries themselves: what a component should expose, what it should hide, how it protects its internal state, and how abstraction allows callers to work without understanding implementation details.