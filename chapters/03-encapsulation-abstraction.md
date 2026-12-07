# Chapter 3

# Encapsulation, Abstraction, and Information Hiding

## Learning objectives

By the end of this chapter, you should be able to:

- distinguish encapsulation, abstraction, and information hiding;
- explain why controlling access to state protects domain invariants;
- design Rust types whose constructors and methods preserve valid states;
- understand Rust's module privacy and public API boundaries;
- use newtypes to give primitive values domain meaning;
- distinguish useful getters from representation leakage;
- design abstractions around capabilities rather than implementation details;
- understand how ownership and borrowing help expose controlled access;
- validate untrusted input at system boundaries.

## 1. The account that accepts impossible states

Imagine that we are implementing a banking application.

A first attempt might represent an account using a structure:

```rust
struct Account {
    id: u64,
    balance_cents: i64,
    closed: bool,
}
```

This is straightforward. A deposit adds to the balance, a withdrawal subtracts from it, and the `closed` field indicates whether the account can still be used.

But consider the states this structure permits:

```rust
Account {
    id: 100,
    balance_cents: -5_000,
    closed: false,
}
```

A negative balance might be valid for certain financial products, but suppose our particular account model does not permit overdrafts. This value is invalid.

There are other problematic combinations:

- An account might be marked closed but still accept deposits.
- A withdrawal might subtract a negative amount, effectively increasing the balance.
- A caller might change the balance directly without recording a transaction.
- Two operations might update the same state according to different validation rules.

The problem is not merely that somebody might write an incorrect function. The structure itself permits states that the domain does not consider valid.

A typical withdrawal function therefore has to defend against several conditions:

```rust
fn withdraw(account: &mut Account, amount_cents: i64) -> bool {
    if account.closed || amount_cents <= 0 {
        return false;
    }

    if account.balance_cents < amount_cents {
        return false;
    }

    account.balance_cents -= amount_cents;
    true
}
```

Every other function that modifies the account must remember the same rules.

What happens when a new developer adds another operation and forgets one of them?

The account's correctness now depends on every caller behaving correctly.

This is the design pressure behind encapsulation.

## 2. Encapsulation: controlling access to state

Encapsulation means grouping related state and behaviour behind a boundary that controls how that state can be accessed or modified.

Instead of allowing every caller to manipulate an account's balance, we expose operations that represent valid account behaviour.

Consider the difference:

```rust
account.balance_cents = 5_000;
```

and:

```rust
account.deposit(5_000);
```

The first statement describes a direct mutation of representation. The second describes a domain operation.

A deposit operation can validate the amount, perform overflow checks, and apply the appropriate business rules. The caller does not need to know how the balance is stored.

The key idea is:

**The type should be responsible for protecting the rules that make its state valid.**

This is more meaningful than simply making fields private. Private fields are a mechanism. Preserving valid states is the design objective.

### 2.1 Encapsulation through constructors and methods

Let's introduce a `Money` type that cannot represent a negative amount.

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Money(i64);

impl Money {
    fn from_cents(value: i64) -> Result<Self, &'static str> {
        if value < 0 {
            return Err("money cannot be negative");
        }

        Ok(Self(value))
    }

    fn cents(self) -> i64 {
        self.0
    }

    fn checked_add(self, other: Self) -> Option<Self> {
        self.0.checked_add(other.0).map(Self)
    }

    fn checked_sub(self, other: Self) -> Option<Self> {
        self.0.checked_sub(other.0)
            .filter(|value| *value >= 0)
            .map(Self)
    }
}
```

The tuple field is private. Code outside the defining module cannot construct an arbitrary `Money` value by directly accessing its inner integer.

Instead, it must use `from_cents`.

The constructor establishes an invariant:

\[
\text{Money.value} \geq 0
\]

The arithmetic methods preserve that invariant.

Notice that `checked_sub` does not merely prevent integer underflow. It also rejects a result below zero, because our particular `Money` model does not permit negative amounts.

The important property is not the use of a constructor by itself. It is that every public way to create or modify the value respects the same rule.

### 2.2 Building an account around valid operations

We can now use `Money` inside an account.

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Account {
    id: u64,
    balance: Money,
}

impl Account {
    fn open(id: u64, opening_balance: i64) -> Result<Self, &'static str> {
        Ok(Self {
            id,
            balance: Money::from_cents(opening_balance)?,
        })
    }

    fn deposit(&mut self, amount: Money) -> Result<(), &'static str> {
        self.balance = self.balance
            .checked_add(amount)
            .ok_or("balance overflow")?;

        Ok(())
    }

    fn withdraw(&mut self, amount: Money) -> Result<(), &'static str> {
        self.balance = self.balance
            .checked_sub(amount)
            .ok_or("insufficient funds")?;

        Ok(())
    }

    fn balance(&self) -> Money {
        self.balance
    }
}
```

Callers can deposit and withdraw, but they cannot directly replace the account's balance.

The account owns the rules governing its state.

This design also demonstrates an important distinction: the `Money` type protects its own invariant, while `Account` protects account-specific rules.

A valid `Money` value is not automatically a valid account operation. A withdrawal can still fail because the account does not contain enough funds.

### 2.3 Representing state transitions with enums

The original structure used a Boolean field:

```rust
closed: bool
```

A Boolean works when there are exactly two meaningful states. But what if the account can also be suspended?

We could introduce another Boolean:

```rust
closed: bool,
suspended: bool,
```

Now the structure permits contradictory combinations, such as an account being both closed and suspended.

An enum expresses the alternatives directly:

```rust
enum AccountStatus {
    Open,
    Suspended,
    Closed,
}
```

Or, when the states have substantially different data and behaviour, the entire account can be represented as:

```rust
enum Account {
    Open {
        id: u64,
        balance: Money,
    },
    Suspended {
        id: u64,
        balance: Money,
    },
    Closed {
        id: u64,
    },
}
```

Now a closed account does not even contain a balance field.

This is an example of making invalid states unrepresentable. Instead of relying on callers to remember that a closed account must not have a balance that can be modified, the data model removes that possibility.

There is a trade-off: state transitions become more explicit, and methods must handle the variants. That additional structure is worthwhile when the states have genuinely different rules.

We will return to this style of modelling in later chapters on type-state and domain design.

## 3. Encapsulation is not secrecy

A common misunderstanding is that encapsulation means hiding everything.

That is not the objective.

A type should hide the decisions that callers do not need to make, while exposing the operations that callers genuinely need.

For example, a caller may need to know an account's identifier and current balance. It does not necessarily need to know whether the balance is stored as an integer, a decimal type, or a collection of transactions.

Rust provides visibility controls for this purpose.

### 3.1 Rust visibility and module boundaries

Consider:

```rust
mod account {
    pub struct Account {
        id: u64,
        balance_cents: i64,
    }

    impl Account {
        pub fn open(id: u64, balance_cents: i64) -> Result<Self, &'static str> {
            if balance_cents < 0 {
                return Err("opening balance cannot be negative");
            }

            Ok(Self {
                id,
                balance_cents,
            })
        }

        pub fn id(&self) -> u64 {
            self.id
        }

        pub fn balance_cents(&self) -> i64 {
            self.balance_cents
        }
    }
}

fn main() {
    let account = account::Account::open(100, 2_000).unwrap();

    println!("Account: {}", account.id());
    println!("Balance: {}", account.balance_cents());
}
```

There are two different visibility decisions here:

- `pub struct Account` makes the type accessible outside the module.
- The fields `id` and `balance_cents` remain private.

A caller can create an account through the public constructor and inspect selected information through public methods. It cannot directly construct the structure using arbitrary field values.

Rust's privacy system is based on modules, not classes. Private items are accessible within their defining module and its descendants, subject to Rust's visibility rules.

This makes modules important design boundaries. A module can expose a small public interface while keeping its internal representation private.

For more detail, see the [Rust Reference: Visibility and Privacy](https://doc.rust-lang.org/reference/visibility-and-privacy.html).

### 3.2 Public methods are part of the contract

Once other code depends on a public method, that method becomes part of the type's API.

Consider:

```rust
pub fn balance_cents(&self) -> i64 {
    self.balance_cents
}
```

This is reasonable if callers genuinely need the current balance.

However, imagine exposing every internal field through a corresponding getter:

```rust
pub fn internal_transaction_count(&self) -> usize { /* ... */ }
pub fn storage_format(&self) -> &str { /* ... */ }
pub fn cached_balance(&self) -> i64 { /* ... */ }
```

Each method potentially commits the implementation to details that may not deserve to be public.

A getter is not automatically good API design merely because it does not allow mutation.

The important question is:

**Does the caller need this information to perform its responsibility?**

If the answer is no, exposing it may create unnecessary coupling.

This connects directly to Chapter 2's discussion of coupling: every exposed detail is something another component can begin depending on.

## 4. Abstraction: describing what something does

Encapsulation controls access to implementation.

Abstraction is about describing a system through the capabilities that matter, while leaving irrelevant details out of the description.

Consider sending an email.

A caller generally wants to communicate a message:

```rust
sender.send(&message);
```

It does not necessarily want to manage:

1. Opening a network connection.
2. Resolving a server address.
3. Performing a handshake.
4. Authenticating.
5. Constructing protocol headers.
6. Transmitting the message.
7. Handling transport-level failures.

Those are implementation details of a particular delivery mechanism.

The useful abstraction is the capability to send a message.

### 4.1 Abstraction through traits

Rust traits can describe such capabilities.

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Message {
    recipient: String,
    subject: String,
    body: String,
}

trait MessageSender {
    fn send(&self, message: &Message) -> Result<(), String>;
}
```

The trait defines what a message sender must provide. It does not specify whether the implementation uses SMTP, an HTTP API, a local mail server, or something else.

A simple implementation for testing might record sent messages:

```rust
use std::sync::Mutex;

struct RecordingSender {
    sent: Mutex<Vec<Message>>,
}

impl RecordingSender {
    fn new() -> Self {
        Self {
            sent: Mutex::new(Vec::new()),
        }
    }
}

impl MessageSender for RecordingSender {
    fn send(&self, message: &Message) -> Result<(), String> {
        self.sent
            .lock()
            .map_err(|_| "recording lock poisoned".to_string())?
            .push(message.clone());

        Ok(())
    }
}
```

A production implementation could use an external email service.

The caller depends on the capability, not the transport implementation.

This is a useful abstraction because it hides a decision that can vary independently.

### 4.2 An abstraction should not erase important behaviour

Abstraction does not mean making every implementation look identical regardless of its behaviour.

Suppose an interface exposes:

```rust
trait DataSource {
    fn get(&self, key: &str) -> Option<String>;
}
```

A caller might assume that `get` is an inexpensive in-memory lookup.

But one implementation might query a remote database, perform network I/O, and fail because of a timeout.

The abstraction has hidden important behaviour.

A more honest contract could expose the possibility of failure:

```rust
trait DataSource {
    fn get(&self, key: &str) -> Result<Option<String>, DataSourceError>;
}
```

The method's return type now communicates two different outcomes:

- `Ok(None)`: the key was not found.
- `Err(error)`: the operation itself failed.

A useful abstraction hides unnecessary implementation details without hiding meaningful costs, effects, or failure modes.

### 4.3 Abstraction is not always a trait

A trait is one way to express an abstraction, but it is not the only way.

A simple function can be an abstraction:

```rust
fn calculate_tax(subtotal_cents: u64, rate_percent: u64) -> u64 {
    subtotal_cents * rate_percent / 100
}
```

A type can be an abstraction:

```rust
struct CustomerId(u64);
```

An enum can represent a finite set of alternatives:

```rust
enum StorageMode {
    Memory,
    Persistent,
}
```

A module can hide a group of implementation decisions behind a small public interface.

Do not introduce a trait merely because two pieces of code look similar. Introduce an abstraction when it communicates a meaningful capability or hides a decision that should be allowed to vary.

Chapter 4 will develop the distinction between composition and trait-based substitution in greater detail.

## 5. Information hiding: protecting design decisions

Information hiding is closely related to encapsulation, but it focuses on a different question:

**Which design decisions should other parts of the system be allowed to know about?**

A data structure's representation is often less stable than the behaviour it provides.

Imagine a cache.

Its first implementation might use a hash map:

```rust
use std::collections::HashMap;

pub struct Cache {
    entries: HashMap<String, String>,
}

impl Cache {
    pub fn new() -> Self {
        Self {
            entries: HashMap::new(),
        }
    }

    pub fn insert(&mut self, key: String, value: String) {
        self.entries.insert(key, value);
    }

    pub fn get(&self, key: &str) -> Option<&str> {
        self.entries.get(key).map(String::as_str)
    }
}
```

Callers can insert and retrieve values. They do not need to know that the cache uses `HashMap`.

Later, the implementation could change to a different data structure, add eviction, or maintain additional metadata.

As long as the public behaviour remains compatible, callers do not need to change.

This is information hiding: an internal design decision is kept behind a stable boundary.

### 5.1 Representation independence

Representation independence means that a type's internal representation can change without requiring callers to change, provided its public contract remains the same.

For example, a `CustomerId` might initially store a `u64`:

```rust
pub struct CustomerId(u64);
```

Later, its representation could change to a UUID:

```rust
pub struct CustomerId(uuid::Uuid);
```

If callers only construct and use the identifier through the intended API, the change may remain internal.

If every caller directly depends on the original integer representation, the change becomes much more difficult.

The goal is not to prevent all change. It is to prevent an internal change from becoming an unnecessary system-wide change.

This is the central idea behind David Parnas's influential paper, *On the Criteria To Be Used in Decomposing Systems into Modules* (1972).

[Read the paper](https://doi.org/10.1145/361598.361623).

### 5.2 Hiding data structures without hiding useful capabilities

Suppose a function returns:

```rust
fn orders() -> Vec<Order>
```

This exposes a concrete collection type.

That may be entirely appropriate if callers need indexing, ownership, or a resizable collection.

But if callers only need to iterate over results, the API might expose an iterator instead:

```rust
fn orders(&self) -> impl Iterator<Item = &Order> {
    self.orders.iter()
}
```

The caller depends on iteration rather than the specific collection.

There is no universal rule that iterators are always better than vectors. The correct interface depends on what callers genuinely need.

Information hiding is not about making APIs as abstract as possible. It is about exposing only the decisions that should be part of the contract.

## 6. Ownership and borrowing as part of the boundary

Rust's ownership system gives encapsulation another dimension.

A public API does not only decide which operations are available. It also decides who owns data and how long references remain valid.

Consider the cache method:

```rust
pub fn get(&self, key: &str) -> Option<&str> {
    self.entries.get(key).map(String::as_str)
}
```

It returns a borrowed string slice rather than a mutable reference to the internal map.

This matters for two reasons:

1. The caller can inspect the value without taking ownership of the cache's stored data.
2. The caller cannot use the returned reference to mutate the internal string.

The returned reference is tied to the lifetime of the cache borrow. The cache cannot be mutably modified while that immutable borrow is still being used.

This is an example of an API whose ownership and borrowing rules reinforce its encapsulation boundary.

Compare the following possibilities:

| API shape | What it communicates |
|---|---|
| `String` | The caller receives owned data |
| `&str` | The caller borrows text |
| `&mut String` | The caller receives mutable access to text |
| `Option<&str>` | A borrowed value may be absent |
| `Result<String, Error>` | An operation may fail while returning owned data |

Choosing among these is not merely a memory-management decision. It affects how callers can interact with the implementation.

### 6.1 Why returning mutable internals can be dangerous

Suppose a cache exposes:

```rust
pub fn entries_mut(&mut self) -> &mut HashMap<String, String> {
    &mut self.entries
}
```

Now callers can remove entries, insert arbitrary values, and modify the map directly.

Perhaps that is intentional. But it means the cache no longer controls all operations on its internal representation.

If the cache later needs to maintain a secondary index or enforce a capacity limit, direct mutable access can make those guarantees difficult to preserve.

A narrower API is often safer:

```rust
pub fn insert(&mut self, key: String, value: String) {
    self.entries.insert(key, value);
}

pub fn remove(&mut self, key: &str) -> Option<String> {
    self.entries.remove(key)
}
```

The cache retains control over its own invariants.

## 7. Newtypes: giving primitive values meaning

A primitive type can represent many unrelated concepts.

For example:

```rust
fn transfer(from: u64, to: u64, amount: u64) {
    // ...
}
```

What does each integer mean?

All three values are `u64`, so the compiler cannot distinguish an account identifier from an amount.

A caller can accidentally swap the first two arguments:

```rust
transfer(destination_id, source_id, amount);
```

The code still compiles.

Newtypes provide a way to give these values distinct identities:

```rust
struct AccountId(u64);
struct MoneyCents(u64);

fn transfer(from: AccountId, to: AccountId, amount: MoneyCents) {
    // ...
}
```

Now the compiler can distinguish these concepts.

A newtype is a tuple struct or ordinary struct that wraps another type. It is often used to express domain meaning, restrict construction, and prevent accidental mixing of values.

### 7.1 Newtypes can enforce invariants

Consider a percentage.

A plain `u8` can represent values from 0 to 255. But a discount percentage should normally be between 0 and 100.

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Percentage(u8);

impl Percentage {
    fn new(value: u8) -> Result<Self, &'static str> {
        if value > 100 {
            return Err("percentage cannot exceed 100");
        }

        Ok(Self(value))
    }

    fn value(self) -> u8 {
        self.0
    }
}
```

The type now communicates more than its storage representation.

It communicates a domain rule.

A function can accept `Percentage` rather than `u8`:

```rust
fn apply_discount(
    subtotal_cents: u64,
    discount: Percentage,
) -> u64 {
    subtotal_cents - subtotal_cents * u64::from(discount.value()) / 100
}
```

The function no longer needs to validate whether the discount is greater than 100. Construction already established that invariant.

This example assumes the multiplication cannot overflow for the application's supported monetary range. A production financial implementation should use checked arithmetic and define rounding and maximum-value policies explicitly.

### 7.2 Newtypes are not automatically useful

Wrapping every primitive value in a new type can create unnecessary boilerplate.

A newtype is particularly useful when:

- two values have the same primitive representation but different meanings;
- a value has construction or validation rules;
- an API should prevent accidental mixing;
- the type deserves domain-specific operations;
- the representation may change independently of callers.

If a wrapper adds no useful meaning, behaviour, or protection, it may not justify its existence.

## 8. Parsing and validation at system boundaries

Most systems receive data from outside their own domain logic.

It may come from:

- HTTP requests;
- configuration files;
- command-line arguments;
- databases;
- message queues;
- files;
- external services.

External data should not be treated as valid merely because it has been converted into a Rust primitive.

Consider a customer identifier received as a string:

```rust
let raw_id = "12345";
```

Parsing it as a `u64` proves that the input is numeric and fits into that integer type.

It does not prove that it is a valid customer identifier.

We can create a dedicated type:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct CustomerId(u64);

#[derive(Debug, PartialEq, Eq)]
enum ParseCustomerIdError {
    Empty,
    NotNumeric,
    ZeroNotAllowed,
}

impl CustomerId {
    fn parse(value: &str) -> Result<Self, ParseCustomerIdError> {
        if value.is_empty() {
            return Err(ParseCustomerIdError::Empty);
        }

        let id = value
            .parse::<u64>()
            .map_err(|_| ParseCustomerIdError::NotNumeric)?;

        if id == 0 {
            return Err(ParseCustomerIdError::ZeroNotAllowed);
        }

        Ok(Self(id))
    }
}
```

The parser establishes the rules for constructing a `CustomerId`.

After successful parsing, internal functions can accept `CustomerId` instead of repeatedly accepting arbitrary strings.

However, there is an important distinction:

- Parsing proves that the input satisfies the type's validation rules.
- A database lookup may prove that the customer actually exists.
- An authorization check may prove that the current user is allowed to access that customer.

These are separate responsibilities and should not be confused.

### 8.1 Validate once, then use the validated representation

A common design mistake is passing raw strings throughout an application and repeatedly validating them.

For example:

```rust
fn create_order(customer_id: &str) {
    // Validate customer_id.
    // Call another function.
    // Validate customer_id again.
    // Pass it to another service.
}
```

Instead, validate at the boundary:

```rust
fn create_order(customer_id: CustomerId) {
    // Work with an already validated identifier.
}
```

This reduces repeated checks and makes function signatures communicate stronger guarantees.

It also makes invalid input harder to accidentally introduce into the domain layer.

## 9. Encapsulation, abstraction, and information hiding are related—but different

These three concepts often appear together, but they answer different questions.

| Concept | Main question | Primary concern |
|---|---|---|
| Encapsulation | Who can access or modify this state? | Controlled access and valid state |
| Abstraction | What capability should callers see? | A useful description of behaviour |
| Information hiding | Which internal decisions should callers not depend on? | Representation independence |

Consider the cache example again:

- Encapsulation prevents arbitrary modification of the cache's internal map.
- Abstraction exposes operations such as `insert` and `get`.
- Information hiding allows the map implementation to change without forcing callers to change.

A well-designed API often uses all three.

They are not separate steps that must always be implemented in a fixed order. They are different perspectives on the same design boundary.

## 10. Common mistakes

### 10.1 Making fields private but exposing everything through getters

Private fields do not automatically produce good encapsulation.

If every field has a public getter and every field has a public setter, the API may simply reproduce the original representation through methods.

Expose information and operations because callers need them, not because the fields exist.

### 10.2 Treating every primitive as a newtype

Newtypes are useful when they provide meaning, safety, or domain behaviour.

Wrapping a value without a clear reason adds ceremony without necessarily improving the design.

### 10.3 Hiding important failure behind an innocent method

An API that looks like a simple in-memory lookup should not conceal a remote network request without communicating its failure and cost.

Abstractions should hide implementation choices, not important behavioural consequences.

### 10.4 Returning mutable references to internal state

Mutable access can allow callers to bypass validation and break invariants.

Return owned values or immutable references when those are sufficient. Expose mutable access only when it is genuinely part of the intended contract.

### 10.5 Putting all validation in the user interface

A user interface can validate input to provide immediate feedback, but domain invariants must not depend on the user interface.

The same domain logic might be called by a command-line tool, a web API, a background job, or a test.

The domain type should enforce its own rules regardless of the entry point.

### 10.6 Confusing hiding with unnecessary complexity

An abstraction that has no meaningful boundary can make a system harder to understand.

Do not create interfaces, wrappers, and layers merely to hide a concrete type. Hide decisions that are likely to change or that callers should not control.

## 11. A practical design method

When designing a new type, work through these questions.

**First: What does this type represent?**

Identify the domain concept. Is it an account, a customer identifier, a validated percentage, or a message?

**Second: What makes a value valid?**

Write down its invariants. Decide which states should be possible and which should not.

**Third: Who should be allowed to create it?**

Choose constructors, parsing functions, or other controlled creation mechanisms.

**Fourth: Which operations are meaningful?**

Prefer domain operations such as `deposit`, `withdraw`, and `close` over unrestricted mutation.

**Fifth: What should callers know?**

Expose the behaviour and information they need. Keep representation decisions private.

**Sixth: What can change independently?**

If the internal representation changes, should callers need to change? If not, hide that representation behind the API.

**Seventh: What does the API promise about ownership and failure?**

Choose between owned values, immutable references, mutable references, `Option`, and `Result` deliberately.

This method is not a mandatory checklist for every small structure. It is a way to reason about boundaries when the design has meaningful invariants or likely changes.

## 12. Exercises

### Exercise 1 — Protect a temperature value

A structure exposes:

```rust
struct Temperature {
    celsius: f64,
}
```

Redesign it so that absolute temperatures below zero Kelvin cannot be represented.

Consider:
- What should the constructor accept?
- What should happen when the input is invalid?
- Should the type expose a getter?
- How should floating-point special values such as `NaN` be handled?

### Exercise 2 — Model account states

Create an account model with three states:

- Open
- Suspended
- Closed

Decide which operations are valid in each state.

Try representing the states with an enum rather than multiple Boolean fields.

### Exercise 3 — Design a cache boundary

Build a cache that supports:

- inserting a key-value pair;
- retrieving a value;
- removing an entry.

Do not expose its internal `HashMap`.

Then explain whether callers need owned values or borrowed references.

### Exercise 4 — Design a message sender

Create a `MessageSender` abstraction and a recording implementation for tests.

Consider which failures should be visible to callers and why.

### Exercise 5 — Find representation leakage

Choose a library API you use regularly.

Identify:
- the behaviour it exposes;
- the internal representation it hides;
- any implementation detail that leaks into its public contract;
- one possible change that should not require callers to change.

### Exercise 6 — Constructor or validation everywhere?

Consider a function that receives a raw customer ID string and passes it through five different modules.

Refactor the design so parsing occurs at the boundary.

Explain which guarantees parsing establishes and which guarantees still require database or authorization checks.

## Chapter summary

Encapsulation controls access to state and keeps the rules governing that state close to the type that owns it. Abstraction describes useful capabilities without requiring callers to understand the mechanism behind them. Information hiding protects internal design decisions so that implementations can evolve without forcing unnecessary changes throughout a system.

Rust supports these ideas through private fields, module visibility, constructors, enums, newtypes, traits, ownership, and borrowing.

The goal is not to hide everything or introduce an abstraction for every type. The goal is to expose a small, meaningful contract that preserves invariants and allows implementation decisions to change independently.

In Chapter 2, we examined how coupling and cohesion influence the boundaries between components. This chapter showed how those boundaries can be enforced through APIs and type design.

Next, Chapter 4 explores how those components can be assembled: composition, delegation, trait-based substitution, and the differences between Rust's approach and traditional inheritance.