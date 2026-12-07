# Chapter 36

# Repository and Unit-of-Work Patterns

## Learning objectives

By the end of this chapter, you should be able to:

- isolate domain code from persistence details;
- implement collection-like repositories;
- distinguish repositories from generic CRUD wrappers;
- coordinate multiple changes through a Unit of Work;
- understand transaction boundaries and atomicity;
- separate read models from write models;
- reason about rollback, concurrency, and persistence failures;
- understand the relationship between repositories, aggregates, and domain-driven design;
- recognise when direct database queries are simpler than introducing these abstractions.

---

## 1. The problem: an order service that opens SQL everywhere

Imagine an application that manages orders.

An order can be created, updated, paid for, cancelled, and retrieved. These operations involve business rules, but they also require persistent storage.

A naive implementation might put SQL directly inside the application service:

```rust
fn pay_order(
    connection: &mut DatabaseConnection,
    order_id: u64,
) -> Result<(), DatabaseError> {
    let order = connection.query(
        "SELECT id, paid FROM orders WHERE id = ?",
        &[order_id],
    )?;

    if order.paid {
        return Err(DatabaseError::AlreadyPaid);
    }

    connection.execute(
        "UPDATE orders SET paid = true WHERE id = ?",
        &[order_id],
    )?;

    Ok(())
}
```

This is not inherently wrong for a small application. Direct SQL can be perfectly reasonable.

The problem emerges as the application grows.

The service now knows:

- how orders are stored;
- how SQL queries are constructed;
- how database rows are represented;
- how database errors are returned;
- how records are updated.

It is responsible for both the business operation and its persistence mechanics.

Suppose the application later moves from one database to another, changes its schema, or needs an in-memory implementation for testing.

The service may require substantial changes even though the business operation itself has not changed.

This creates unnecessary coupling between domain behavior and persistence infrastructure.

A Repository introduces a boundary between them.

Instead of asking the service to execute SQL, it asks a repository to retrieve and save an order.

```text
       Application Service
               |
               v
        Order Repository
               |
               v
       Persistence Adapter
               |
               v
           Database
```

The service understands orders and their operations.

The repository understands how those orders are retrieved and persisted.

The database adapter understands the actual storage technology.

These responsibilities can evolve independently.

---

## 2. What is a Repository?

A Repository provides an interface for accessing persisted domain objects.

Its interface often resembles a collection.

For example:

```rust
trait OrderRepository {
    fn find(&mut self, id: u64) -> Option<Order>;

    fn save(
        &mut self,
        order: &Order,
    ) -> Result<(), &'static str>;
}
```

The application does not need to know whether the repository uses:

- an in-memory `HashMap`;
- SQLite;
- PostgreSQL;
- a remote database service;
- another persistence mechanism.

It interacts with the repository's contract.

The repository translates between the application's domain-oriented operations and the underlying persistence system.

### 2.1 A basic order example

Let's begin with a simple domain model:

```rust
#[derive(Debug, Clone)]
struct Order {
    id: u64,
    paid: bool,
}
```

We define a repository interface:

```rust
trait OrderRepository {
    fn find(&mut self, id: u64) -> Option<Order>;

    fn save(
        &mut self,
        order: &Order,
    ) -> Result<(), &'static str>;
}
```

The interface describes what the application needs, not how storage works.

Now implement it using an in-memory collection:

```rust
use std::collections::HashMap;

struct MemoryOrders(HashMap<u64, Order>);

impl OrderRepository for MemoryOrders {
    fn find(&mut self, id: u64) -> Option<Order> {
        self.0.get(&id).cloned()
    }

    fn save(
        &mut self,
        order: &Order,
    ) -> Result<(), &'static str> {
        self.0.insert(order.id, order.clone());
        Ok(())
    }
}
```

This implementation stores orders in a `HashMap`.

It is useful for tests and demonstrations, but it does not provide durable persistence. All data disappears when the process exits.

The important point is that the application service does not need to know that.

### 2.2 The application service

Now consider the operation that marks an order as paid:

```rust
fn pay<R: OrderRepository>(
    repo: &mut R,
    id: u64,
) -> Result<(), &'static str> {
    let mut order = repo
        .find(id)
        .ok_or("order missing")?;

    if order.paid {
        return Err("order already paid");
    }

    order.paid = true;

    repo.save(&order)
}
```

The service performs the operation through the repository.

It does not construct SQL statements or inspect database rows.

The operation has three steps:

1. Retrieve the order.
2. Apply the business rule.
3. Persist the modified order.

This separation allows the same service logic to work with different repository implementations, provided they obey the same contract.

### 2.3 Why does `find` return an owned value?

The example uses:

```rust
Option<Order>
```

rather than:

```rust
Option<&Order>
```

A database-backed repository usually cannot return a reference into a temporary database row or query result.

Returning an owned domain object gives the caller a value independent of the repository's internal storage representation.

The repository controls how that value is constructed.

A real application may use references for an in-memory repository or more specialised APIs, but returning owned domain objects is a practical default for persistence boundaries.

### 2.4 Repository operations should express domain intent

A repository should not automatically become a generic collection of every possible database operation.

Compare:

```rust
trait OrderRepository {
    fn find(&mut self, id: u64) -> Option<Order>;
    fn save(&mut self, order: &Order) -> Result<(), Error>;
}
```

with a generic interface containing dozens of methods:

```text
insert
update
delete
find
find_all
find_by_field
find_by_column
execute_query
execute_raw_sql
update_where
delete_where
```

The second interface risks exposing database mechanics rather than expressing what the application needs.

A repository should provide useful access to domain objects.

For an order system, useful methods might include:

```rust
trait OrderRepository {
    fn find(&mut self, id: OrderId) -> Result<Option<Order>, RepositoryError>;

    fn find_pending(
        &mut self,
        customer: CustomerId,
    ) -> Result<Vec<Order>, RepositoryError>;

    fn save(
        &mut self,
        order: &Order,
    ) -> Result<(), RepositoryError>;
}
```

The methods communicate application-relevant operations.

They do not require callers to know table names or SQL syntax.

Not every repository needs all these methods. Add operations when the domain or application actually requires them.

---

## 3. Repository boundaries and domain independence

A repository should hide persistence details, but that does not mean every type in the application must be independent of every database-related concept.

The important distinction is which layer owns which responsibility.

Consider three conceptual layers:

```text
Application Layer
       |
       v
Domain Layer
       |
       ^
       |
Persistence Adapter
```

A more precise dependency arrangement is:

```text
Application Service
       |
       v
Repository Interface
       ^
       |
Database Repository
       |
       v
Database Driver
```

The application depends on the repository contract.

The database implementation satisfies that contract.

This is an example of dependency inversion: the application does not need to depend directly on a particular database implementation.

### 3.1 Mapping database rows to domain objects

A database might store an order in a table:

```text
orders
--------------------------------
id          BIGINT
paid        BOOLEAN
created_at  TIMESTAMP
```

The application should not necessarily use the database row itself as its domain model.

Instead, the repository can translate between representations:

```text
Database Row
     |
     v
Repository Mapping
     |
     v
Domain Order
```

The reverse happens during persistence:

```text
Domain Order
     |
     v
Repository Mapping
     |
     v
Database Row
```

This separation is useful because database schemas and domain models evolve for different reasons.

For example, the database may add an index, change a column representation, or introduce a denormalised field without requiring the domain object to expose those details.

### 3.2 Avoid leaking persistence types

A repository interface should generally avoid returning database-specific rows, query builders, or connection objects.

For example, an application-level interface like this weakens the boundary:

```rust
trait OrderRepository {
    fn find(
        &mut self,
        id: u64,
    ) -> Result<SqlRow, DatabaseError>;
}
```

Now every caller needs to understand the database representation.

A domain-oriented result is usually more appropriate:

```rust
trait OrderRepository {
    fn find(
        &mut self,
        id: u64,
    ) -> Result<Option<Order>, RepositoryError>;
}
```

The database adapter owns the conversion.

### 3.3 Persistence errors are not necessarily domain errors

A missing order, an already-paid order, and a database connection failure are different kinds of outcomes.

For example:

- `OrderNotFound` may be an application or domain-level result.
- `AlreadyPaid` is a business-rule violation.
- `ConnectionUnavailable` is a persistence failure.
- `SerializationFailure` may indicate a transaction conflict.

Avoid collapsing all of these into one generic string.

A more expressive design might define:

```rust
#[derive(Debug)]
enum RepositoryError {
    ConnectionUnavailable,
    QueryFailed,
    SerializationFailure,
}
```

The application service can then distinguish business outcomes from infrastructure failures.

The exact error model depends on the application, but the boundary should preserve useful information rather than erase it.

---

## 4. The problem with multiple related changes

A repository isolates persistence for an individual object or aggregate.

But many application operations involve multiple related changes.

Imagine a payment operation that must:

1. mark an order as paid;
2. record a payment;
3. update an account balance;
4. create an event indicating that the order was paid.

What happens if the first three operations succeed but the fourth fails?

The system may now contain inconsistent information.

For example:

```text
Order: Paid
Payment: Recorded
Account: Updated
Event: Missing
```

The application has performed only part of the intended operation.

This is where transaction coordination becomes important.

A database transaction provides a mechanism for treating several database changes as one unit.

A Unit of Work coordinates those changes.

---

## 5. What is a Unit of Work?

A Unit of Work represents a scope of related changes that should be committed together.

Its responsibilities commonly include:

- tracking modified objects;
- tracking newly created objects;
- tracking objects scheduled for deletion;
- coordinating persistence;
- committing changes;
- rolling back changes when necessary.

Conceptually:

```text
             Unit of Work
                  |
       +----------+----------+
       |          |          |
       v          v          v
     Order     Payment     Account
       |          |          |
       +----------+----------+
                  |
                  v
             Commit
                  |
                  v
              Database
```

Instead of saving each change independently, the application coordinates them through one transaction boundary.

### 5.1 A simple Unit of Work representation

The original chapter introduces this minimal structure:

```rust
use std::collections::HashMap;

struct UnitOfWork {
    dirty: HashMap<u64, Order>,
    committed: bool,
}
```

The `dirty` collection contains orders that have been modified.

The `committed` field records whether the unit has been marked as committed.

A basic implementation might look like this:

```rust
impl UnitOfWork {
    fn register_dirty(&mut self, order: Order) {
        self.dirty.insert(order.id, order);
    }

    fn commit(&mut self) -> Result<(), &'static str> {
        self.committed = true;
        Ok(())
    }
}
```

This demonstrates the idea of collecting changes and committing them together.

However, it is important to understand what this example does not provide.

It does not:

- write anything to a database;
- acquire a database transaction;
- guarantee atomicity;
- roll back modifications;
- handle concurrent transactions;
- recover from process failure.

Setting `committed = true` is not the same as committing a real transaction.

The structure is a conceptual illustration, not a production Unit of Work.

---

## 6. What makes a real transaction atomic?

Database transactions commonly provide the ACID properties:

| Property | Meaning |
|---|---|
| Atomicity | The transaction's changes succeed together or are rolled back together |
| Consistency | Constraints and invariants are preserved |
| Isolation | Concurrent transactions are controlled according to the isolation level |
| Durability | Committed changes survive according to the database's durability guarantees |

A Unit of Work often coordinates the application's use of a database transaction.

The actual atomicity comes from the transaction mechanism of the persistence system.

Consider a simplified payment operation:

```text
BEGIN TRANSACTION

1. Update order
2. Insert payment record
3. Update account balance
4. Insert outbox event

COMMIT
```

If step 3 fails, the application should not commit steps 1 and 2 independently.

It should roll back the transaction.

The result should be:

```text
Order: Unchanged
Payment: Not recorded
Account: Unchanged
Outbox Event: Not inserted
```

This assumes all four changes are performed inside the same transactional database boundary.

### 6.1 Why separate connections matter

Suppose an application opens two independent database connections:

```text
Connection A
    |
    v
Update Order

Connection B
    |
    v
Insert Payment
```

A transaction on connection A does not automatically include operations performed through connection B.

If the second operation fails, rolling back connection A does not necessarily undo connection B.

Therefore:

**A Unit of Work must coordinate the actual transaction boundary. It cannot claim atomicity merely because it groups several repository calls.**

For ordinary relational database transactions, repositories participating in one Unit of Work should use the same transaction or connection context.

Distributed operations across separate databases or services require different coordination mechanisms.

---

## 7. Coordinating repositories through a transaction

A practical design can give a Unit of Work access to repositories that share a database transaction.

The following is a conceptual interface:

```rust
trait OrderRepository {
    fn find(
        &mut self,
        id: u64,
    ) -> Result<Option<Order>, RepositoryError>;

    fn save(
        &mut self,
        order: &Order,
    ) -> Result<(), RepositoryError>;
}

trait PaymentRepository {
    fn save(
        &mut self,
        payment: &Payment,
    ) -> Result<(), RepositoryError>;
}

trait UnitOfWork {
    type Orders: OrderRepository;
    type Payments: PaymentRepository;

    fn orders(&mut self) -> &mut Self::Orders;

    fn payments(&mut self) -> &mut Self::Payments;

    fn commit(self) -> Result<(), UnitOfWorkError>;
}
```

This design communicates an important idea: the repositories are accessed through one Unit of Work.

The concrete implementation would create a database transaction and construct repository adapters that use it.

A simplified lifecycle is:

```text
Application Service
       |
       v
Create Unit of Work
       |
       v
Begin Database Transaction
       |
       v
Load Order
       |
       v
Modify Order
       |
       v
Save Order
       |
       v
Save Payment
       |
       v
Commit Transaction
```

If an operation fails before commit, the Unit of Work should roll back or allow the underlying transaction to roll back when it is dropped, according to the database library's guarantees.

The exact implementation depends on the database driver and transaction API.

### 7.1 Why does `commit` consume `self`?

Notice the method:

```rust
fn commit(self) -> Result<(), UnitOfWorkError>;
```

It consumes the Unit of Work.

This can be useful because committing ends that unit's lifecycle.

After successful consumption, the caller cannot continue using the same Unit of Work.

This is one way Rust's ownership system can help express a lifecycle boundary.

However, consuming `self` alone does not guarantee correct transaction semantics.

The concrete implementation still needs to handle:

- commit failure;
- rollback behavior;
- connection cleanup;
- transaction ownership;
- errors during repository operations.

The type signature helps communicate the intended lifecycle, but correctness ultimately depends on the implementation.

---

## 8. Rollback and in-memory implementations

An in-memory Unit of Work can demonstrate change tracking and rollback, but it must be designed carefully.

Consider an application that stores orders in a `HashMap`.

A naive implementation might modify the stored object immediately:

```rust
orders.insert(order.id, order);
```

If the application later decides to roll back, the previous value is already gone unless it was preserved.

A simple solution is to keep a working copy.

Conceptually:

```text
Original State
      |
      v
Working Copy
      |
      +---- Changes
      |
      v
Commit or Discard
```

One possible implementation is:

```rust
use std::collections::HashMap;

#[derive(Debug, Clone)]
struct Order {
    id: u64,
    paid: bool,
}

struct MemoryUnitOfWork {
    original: HashMap<u64, Order>,
    working: HashMap<u64, Order>,
}
```

When a Unit of Work begins, it receives a snapshot of the original state:

```rust
impl MemoryUnitOfWork {
    fn new(
        orders: &HashMap<u64, Order>,
    ) -> Self {
        Self {
            original: orders.clone(),
            working: orders.clone(),
        }
    }

    fn find(&self, id: u64) -> Option<&Order> {
        self.working.get(&id)
    }

    fn find_mut(&mut self, id: u64) -> Option<&mut Order> {
        self.working.get_mut(&id)
    }

    fn commit(
        self,
        destination: &mut HashMap<u64, Order>,
    ) {
        *destination = self.working;
    }

    fn rollback(self) {
        // Discarding the working copy leaves
        // the original collection unchanged.
    }
}
```

The implementation uses cloned collections for simplicity.

The important behavior is that changes occur in `working`, not in the original collection.

If the Unit of Work is discarded, the original collection remains unchanged.

If it is committed, the working collection replaces the destination.

### 8.1 Limitations of this example

This is not a concurrent transaction implementation.

It does not protect against another writer modifying the destination between the creation of the working copy and the commit.

It also clones the entire collection, which may be expensive.

A real in-memory transaction system might instead use:

- a write set;
- a change log;
- version numbers;
- optimistic concurrency checks;
- locks around the commit operation.

The example demonstrates rollback through isolation of working state, not database-level transaction guarantees.

### 8.2 Dirty tracking

A Unit of Work does not necessarily need to copy every object.

It can track only modified objects.

For example:

```rust
struct MemoryUnitOfWork {
    dirty: HashMap<u64, Order>,
    deleted: Vec<u64>,
}
```

The `dirty` collection records modified orders.

The `deleted` collection records orders scheduled for removal.

At commit time, the implementation applies the changes to the underlying store.

This resembles the original chapter's `dirty` map.

However, a production implementation must define what happens when:

- the same object is modified multiple times;
- an object is both modified and deleted;
- two units of work modify the same object;
- the commit operation fails halfway through.

These are transaction semantics, not merely collection-management details.

---

## 9. Read models and write models

An application does not always need the same representation for reading and writing.

Consider an order dashboard.

It may need:

- order ID;
- customer name;
- number of items;
- total amount;
- payment status;
- shipping status.

The domain model may represent these concepts through several related objects.

Loading the complete domain model just to display a dashboard may be unnecessary.

A read model can provide exactly the information the screen needs.

### 9.1 Write model

The write model represents objects and operations that enforce business rules.

For example:

```rust
struct Order {
    id: u64,
    paid: bool,
    lines: Vec<OrderLine>,
}
```

It may expose methods such as:

```rust
impl Order {
    fn mark_paid(&mut self) -> Result<(), OrderError> {
        if self.paid {
            return Err(OrderError::AlreadyPaid);
        }

        self.paid = true;
        Ok(())
    }
}
```

The write model protects invariants.

### 9.2 Read model

A read model may be a simple structure:

```rust
struct OrderSummary {
    id: u64,
    customer_name: String,
    item_count: usize,
    total: u64,
    paid: bool,
}
```

It is designed for a query or presentation requirement.

The application can retrieve it without reconstructing every domain object.

```rust
trait OrderQueries {
    fn find_summary(
        &self,
        id: u64,
    ) -> Result<Option<OrderSummary>, QueryError>;
}
```

This query interface is separate from the write-oriented repository.

### 9.3 Why separate them?

The read and write paths often have different requirements.

| Write model | Read model |
|---|---|
| Enforces business rules | Optimised for retrieval |
| Changes domain state | Presents information |
| May load aggregates | May use joins or projections |
| Protects invariants | May be denormalised |
| Uses domain operations | Uses query-specific structures |

This separation is associated with Command Query Responsibility Segregation (CQRS).

CQRS separates operations that change state from operations that retrieve information.

It does not necessarily require separate databases.

A small application might use different interfaces over the same database.

A larger system might use separate read storage, projections, or asynchronous updates.

### 9.4 Eventual consistency in separate read models

If the write model and read model are updated through separate processes, the read model may temporarily lag behind.

For example:

```text
Order Paid
    |
    v
Write Database
    |
    v
Publish Event
    |
    v
Update Read Projection
```

Immediately after payment, a dashboard may still show the previous status.

This is eventual consistency.

The application must decide whether that delay is acceptable.

A payment confirmation screen may need to use the authoritative write result rather than wait for an asynchronous dashboard projection.

Do not introduce separate read models merely because CQRS is popular. Use them when query requirements justify the additional complexity.

---

## 10. Repository and Unit of Work with aggregates

The repository and Unit of Work concepts become especially important when working with domain aggregates.

An aggregate is a group of domain objects that protects a set of invariants through a defined boundary.

For example, an order may contain:

```text
Order
 |
 +-- OrderLine
 |
 +-- OrderLine
 |
 +-- OrderLine
```

The order controls changes to its lines.

A repository might load and save the entire aggregate rather than exposing each order line as an independently persisted object.

Conceptually:

```text
Order Repository
       |
       v
Load Order Aggregate
       |
       v
Apply Domain Operation
       |
       v
Persist Aggregate Changes
```

This helps keep business rules inside the domain model.

The next chapter, Domain-Driven Design Fundamentals, explores entities, value objects, aggregates, and bounded contexts in greater detail.

### 10.1 One repository per aggregate root

A common DDD convention is to provide a repository for an aggregate root.

For example:

```rust
trait OrderRepository {
    fn find(&mut self, id: OrderId) -> Result<Option<Order>, RepositoryError>;

    fn save(
        &mut self,
        order: &Order,
    ) -> Result<(), RepositoryError>;
}
```

The application retrieves an `Order`, then invokes its domain operations.

It does not independently modify arbitrary internal order lines through unrelated repositories.

This protects the aggregate's invariants.

### 10.2 Do not confuse aggregate boundaries with database tables

An aggregate is a domain consistency boundary, not necessarily a single database table.

One aggregate may map to multiple tables.

Several database records may be loaded and persisted together as one aggregate.

Conversely, a database table may contain records belonging to different domain concepts.

The repository's responsibility is to reconstruct and persist the domain object according to its contract.

It should not simply mirror the database schema.

---

## 11. Transaction boundaries and external systems

A database transaction can coordinate changes within its own transactional boundary.

It cannot automatically make an external service part of the same atomic transaction.

Imagine an order-payment operation:

```text
1. Mark order as paid in database.
2. Charge external payment provider.
3. Send confirmation email.
```

The database transaction cannot automatically roll back a payment provider's successful charge or retract an email already sent.

These are external side effects.

A naive approach might keep the database transaction open while making network calls.

That can create long-running transactions, locks, contention, and difficult failure handling.

### 11.1 The transactional outbox

A common solution for reliable event publication is the transactional outbox pattern.

Instead of immediately publishing an event to an external message broker, the application inserts an outbox record in the same database transaction as the domain changes.

```text
BEGIN TRANSACTION

1. Update Order
2. Insert Payment
3. Insert Outbox Event

COMMIT
```

A separate worker later reads the outbox and publishes the event.

```text
Database Transaction
       |
       +---- Order Updated
       |
       +---- Payment Recorded
       |
       +---- Outbox Event Saved
                    |
                    v
              Outbox Worker
                    |
                    v
               Message Broker
```

The key guarantee is that the domain change and the outbox record are committed together within the same database transaction.

The event is not lost merely because the application crashes after committing but before publishing.

However, publication may happen more than once.

The worker might publish an event successfully and crash before marking the outbox record as processed.

Therefore, consumers should be prepared for duplicate delivery, typically through idempotent handling or event-ID deduplication.

This connects directly to Chapter 32, Event-Driven Architecture.

### 11.2 Sagas and distributed workflows

If an operation spans multiple independent services, a single local database transaction is not enough.

For example:

```text
Order Service
      |
      v
Payment Service
      |
      v
Inventory Service
      |
      v
Shipping Service
```

Each service owns its own data and transaction boundary.

The workflow may use a Saga: a sequence of local transactions with compensating actions for failures.

A compensation is not necessarily a true rollback.

If a payment has already been captured, a compensation may issue a refund rather than erase the original charge.

This distinction matters:

- **Database rollback:** reverses uncommitted changes within a transaction.
- **Compensation:** performs a new business operation to counteract an earlier completed operation.

A Unit of Work is appropriate for coordinating local persistence changes. It should not be mistaken for a distributed transaction coordinator.

---

## 12. Concurrency and transaction conflicts

A transaction may read data that another transaction changes before the first transaction commits.

Consider two workers attempting to pay the same order.

```text
Worker A                 Worker B
   |                         |
   v                         v
Read: unpaid              Read: unpaid
   |                         |
   v                         v
Mark paid                 Mark paid
   |                         |
   v                         v
Commit                    Commit
```

Without appropriate concurrency control, both workers may believe they successfully paid the order.

The application needs a strategy to protect the invariant.

### 12.1 Optimistic concurrency

Optimistic concurrency uses a version number.

For example:

```rust
struct Order {
    id: u64,
    version: u64,
    paid: bool,
}
```

The database update can require the version that was originally read:

```sql
UPDATE orders
SET paid = true,
    version = version + 1
WHERE id = ?
  AND version = ?;
```

If no row is updated, another transaction may have changed the order.

The application can then reload the object, report a conflict, or retry according to its policy.

### 12.2 Pessimistic concurrency

Pessimistic concurrency uses locks to prevent conflicting operations.

A transaction might lock the relevant order row before checking and updating it.

This can simplify certain consistency requirements, but locks introduce contention and deadlock risks.

### 12.3 The Unit of Work does not solve concurrency by itself

A Unit of Work coordinates changes within a transaction scope.

It does not automatically prevent two independent units of work from modifying the same data incorrectly.

Concurrency control must be provided by the database, the application, or both.

The chosen strategy should match the business invariant and workload.

---

## 13. Repository versus direct query functions

Repositories are useful, but they are not mandatory.

A small application might have a simple function:

```rust
fn find_order(
    connection: &mut DatabaseConnection,
    id: u64,
) -> Result<Option<Order>, DatabaseError> {
    // Execute query and map the result.
    todo!()
}
```

There is nothing inherently wrong with this.

A repository abstraction adds value when it creates a meaningful boundary.

For example:

- multiple application services need the same domain-oriented access;
- domain logic should not depend on a particular database;
- an in-memory implementation is valuable for tests;
- aggregate persistence has meaningful rules;
- transaction coordination needs an explicit interface.

It may add little value when:

- the application has only a few simple queries;
- the database is already an accepted dependency of the application layer;
- a repository merely forwards every call to the database driver;
- the abstraction hides useful query capabilities;
- maintaining generic CRUD interfaces costs more than it saves.

A direct query function can be more readable than a repository hierarchy.

Choose based on the actual boundary you need.

---

## 14. Common mistakes

### 14.1 Building generic CRUD repositories everywhere

Not every database table needs its own elaborate repository abstraction.

A repository should express meaningful access to domain objects.

Avoid creating layers that only forward `insert`, `update`, `delete`, and `find` calls without adding useful semantics.

### 14.2 Returning database rows to domain services

Returning raw SQL rows exposes persistence details.

Prefer mapping to domain types or purpose-built query results at the persistence boundary.

### 14.3 Treating `commit()` as proof of atomicity

A method named `commit` does not create a database transaction by itself.

The implementation must use an actual transaction and coordinate all participating operations within its scope.

### 14.4 Saving each object independently

If several changes must succeed together, saving each object through unrelated connections can create partial updates.

Define the transaction boundary explicitly.

### 14.5 Ignoring rollback

A Unit of Work should have a clear failure and rollback policy.

A dirty map alone does not provide rollback.

The implementation must preserve original state or rely on a real transaction mechanism.

### 14.6 Confusing rollback with compensation

Rollback reverses uncommitted work within a transaction.

Compensation is a separate business operation used to address an already-completed action.

They are not interchangeable.

### 14.7 Treating repositories as aggregate boundaries

A repository does not automatically protect domain invariants.

The aggregate and its operations must enforce those rules.

The repository is responsible for loading and persisting the relevant domain boundary.

### 14.8 Ignoring concurrent modifications

A Unit of Work does not automatically prevent conflicting updates.

Use transaction isolation, locks, version checks, or other concurrency controls as appropriate.

### 14.9 Overengineering read and write models

CQRS can improve complex systems, but separate models and projections introduce synchronization and consistency concerns.

Start with a shared model if it satisfies the application's requirements.

---

## 15. Exercises

### Exercise 1 — Add `find_by_customer`

Extend the original `OrderRepository` with a method that retrieves orders belonging to a customer.

Consider:

- how customer identity is represented;
- whether the result should be a collection;
- how the in-memory implementation would search;
- how a database implementation would query efficiently.

### Exercise 2 — Implement rollback for dirty in-memory objects

Extend the original `UnitOfWork` structure.

Requirements:

- track modified orders;
- preserve their original values;
- support commit;
- support rollback;
- ensure rollback does not modify the original collection.

Explain why merely clearing the `dirty` map is insufficient if the original objects were already modified.

### Exercise 3 — Compare repository and direct SQL APIs

Implement the same order lookup through:

1. a direct database query function;
2. a repository interface.

Compare:

- coupling;
- readability;
- testability;
- abstraction overhead;
- ease of changing persistence implementations.

Explain which design you would choose for a small application and why.

### Exercise 4 — Add an outbox record to a Unit of Work

Design a Unit of Work that saves:

- a modified order;
- a payment record;
- an outbox event.

Explain how all three records must participate in the same database transaction.

Then describe how a separate worker publishes the outbox event and handles duplicate publication.

### Exercise 5 — Test duplicate save behavior

Consider a repository receiving two saves for the same order ID.

Define the intended behavior:

- should the second save overwrite the first?
- should it return a conflict?
- should it perform an update only if the version matches?
- how should concurrent updates be handled?

Implement and test the behavior in an in-memory repository.

### Exercise 6 — Design an aggregate repository

Create an order aggregate containing order lines.

Define:

- the aggregate root;
- the repository interface;
- the operations that modify the order;
- the persistence representation.

Explain why individual order lines should not necessarily have independent repositories.

### Exercise 7 — Design a transaction boundary

A payment operation must update an order, insert a payment record, and create an outbox event.

Draw the transaction boundary.

Explain what happens if each individual operation fails.

Identify which operations can be rolled back by the database transaction and which operations require separate compensation.

### Exercise 8 — Separate read and write models

Design:

- a write model that protects order invariants;
- a read model for an order dashboard.

Explain why the dashboard might not need to load the full domain aggregate.

Discuss whether the two models need separate databases.

---

## Chapter summary

A Repository isolates domain-oriented access to persisted objects from the underlying storage implementation.

It provides a useful boundary between application logic and persistence mechanics. Its interface should express meaningful domain operations rather than expose database-specific details or become a generic CRUD wrapper.

A Unit of Work coordinates related changes within a defined scope. It tracks modifications and coordinates their commit or rollback.

However, a Unit of Work does not automatically provide atomicity. Real atomicity depends on a transaction mechanism that includes every participating database operation within the same transaction boundary.

Read models and write models may also be separated when query requirements differ substantially from domain-update requirements. This is related to CQRS, but it does not require separate databases in every application.

Repositories and Units of Work become especially useful when working with aggregate boundaries, which will be explored in the next chapter.

The central design principle is:

**Keep persistence mechanics behind meaningful domain boundaries, and make the scope of every transaction explicit.**