# Chapter 44

# Ownership-Driven Architecture

## Learning objectives

By the end of this chapter, you should be able to:

- assign state and resource ownership to architectural components;
- distinguish ownership transfer from borrowing and shared access;
- move data across component boundaries instead of unnecessarily sharing mutable state;
- use ownership boundaries to reduce synchronization requirements;
- decide when borrowing, cloning, or shared ownership is appropriate;
- design state transitions that preserve invariants;
- reason about resource lifecycles and ownership across pipelines.

## 1. Architecture begins with responsibility

Consider a document-processing system.

A document enters the system, gets normalized, validated, enriched with metadata, and eventually published. Each stage performs a different responsibility.

A natural first implementation might pass references to the same document through every stage. Each component receives access to the document and performs its operation.

This can work, but it raises architectural questions:

- Who is responsible for the document?
- Which component is allowed to modify it?
- Can two stages modify it simultaneously?
- How long must the document remain alive?
- When can the document be safely published?
- What happens when processing fails halfway through?

These are not merely questions about Rust syntax. They describe the relationships between components.

Rust makes those relationships particularly important because ownership, borrowing, and lifetimes are part of the language's safety model.

**Ownership-driven architecture** means designing component responsibilities around who owns the data and resources they work with, rather than treating ownership as an implementation detail added after the architecture is designed.

A component should have a clear relationship with the state it processes. Sometimes it temporarily borrows that state. Sometimes it takes ownership, transforms it, and transfers the result to another component.

The important decision is knowing which relationship the architecture actually needs.

## 2. The service that receives borrowed state forever

Imagine a processing service in which every stage stores references to a shared document.

The document is created somewhere near the beginning of the application, while multiple components retain references to it. As the system grows, those references spread through the architecture.

A simplified conceptual structure might look like this:

```text
Document Owner
      |
      v
  Normalizer
      |
      v
  Validator
      |
      v
  Publisher
```

Each stage depends on the original document remaining alive.

This creates several possible complications:

- The owner must outlive every component borrowing the document.
- Mutable access becomes difficult when multiple references overlap.
- Components become coupled to the lifetime of the original document.
- A stage cannot independently own or retain the result of its processing.
- The architecture may require unnecessary coordination around shared state.

Borrowing is not inherently problematic. It is often the best way to read data efficiently. The problem appears when temporary access becomes the default relationship between components, even when a component should become responsible for the result.

Consider a simpler design:

```rust
#[derive(Debug)]
struct Document {
    text: String,
}

struct Stage;

impl Stage {
    fn normalize(mut document: Document) -> Document {
        document.text = document.text.trim().to_owned();
        document
    }
}

fn main() {
    let document = Document {
        text: "  hello  ".to_owned(),
    };

    let document = Stage::normalize(document);

    println!("{:?}", document);
}
```

The `normalize` function receives ownership of the document.

It can modify the document because it owns the value. When the function returns, ownership transfers back to the caller.

The original binding is no longer used after the move. The returned value becomes the new owner.

Conceptually:

```text
Caller
  |
  | transfers ownership
  v
Normalizer
  |
  | returns ownership
  v
Caller
```

This example is intentionally small, but the architectural principle is important: a component can take responsibility for a value, perform its operation, and return the resulting state without requiring a shared mutable reference.

### Why does this matter?

The normalizer does not need to know who created the document.

It does not need to know how long some external owner will keep the original value alive.

It only needs to know that it receives a valid `Document` and returns a valid `Document`.

This creates a more explicit boundary between the component and the rest of the application.

## 3. Ownership transfer is not copying

Before going further, distinguish three operations:

1. Moving a value transfers ownership.
2. Borrowing a value provides temporary access.
3. Cloning a value creates another value according to that type's `Clone` implementation.

Consider:

```rust
let first = String::from("Rust");

let second = first;
```

The `String` has moved into `second`.

The original binding, `first`, can no longer be used. However, this does not mean Rust copied the entire string into a new heap allocation.

A `String` manages a heap buffer. Moving it transfers responsibility for that buffer to the new owner. It does not ordinarily duplicate the buffer's contents.

By contrast:

```rust
let first = String::from("Rust");

let second = first.clone();
```

Here, both values remain usable because `clone()` creates an independent string value with its own owned buffer.

This distinction matters architecturally.

Suppose an import pipeline has four stages:

```text
File Reader
     |
     v
   Parser
     |
     v
 Validator
     |
     v
 Database Writer
```

If every stage clones the entire parsed document before processing it, the system may create unnecessary allocations and memory traffic.

If each stage receives ownership when responsibility genuinely changes, the same data can move through the pipeline without repeatedly duplicating its contents.

This does not mean every function should take ownership. A function that only needs to inspect a document should generally borrow it.

The distinction is about responsibility, not about making every function consume its arguments.

## 4. Ownership and borrowing describe different relationships

Rust provides two common forms of borrowing:

- `&T`: shared, immutable access;
- `&mut T`: exclusive, mutable access.

These references do not transfer ownership.

A component receiving `&T` can inspect the value without becoming responsible for its destruction.

A component receiving `&mut T` can modify the value, but it has exclusive mutable access for the duration of that borrow.

The distinction can be summarized as follows:

| Relationship | Ownership transferred? | Access |
|---|---:|---|
| `T` | Yes, unless `T: Copy` | Owned value |
| `&T` | No | Shared read-only access |
| `&mut T` | No | Exclusive mutable access |
| `T::clone()` | Creates another value | Depends on the cloned type |

These relationships should influence component design.

### Borrow when access is temporary

Suppose a validator only needs to inspect a document.

```rust
struct Document {
    text: String,
}

struct Validator;

impl Validator {
    fn is_valid(document: &Document) -> bool {
        !document.text.trim().is_empty()
    }
}
```

The validator does not need ownership. It does not modify the document, retain it, or become responsible for its lifecycle.

Borrowing is the natural choice.

### Borrow mutably when the owner remains responsible

Suppose a normalizer should modify a document while the caller retains ownership.

```rust
struct Normalizer;

impl Normalizer {
    fn normalize(document: &mut Document) {
        document.text = document.text.trim().to_owned();
    }
}
```

This is also a perfectly reasonable design.

The caller owns the document, while the normalizer temporarily receives exclusive mutable access.

There is no architectural requirement to consume and return a value whenever mutation occurs.

### Consume when responsibility changes

Now suppose a component finalizes a document and transfers it to a publishing system.

```rust
struct Publisher;

impl Publisher {
    fn publish(document: Document) {
        println!("Publishing: {}", document.text);
    }
}
```

The publisher receives ownership because it is now responsible for the document during publication.

After the function finishes, the document is dropped unless ownership has been transferred elsewhere.

This is a meaningful ownership boundary: the previous component no longer controls the document's lifecycle.

**Design rule:** Borrow when a component needs access. Use mutable borrowing when it needs temporary exclusive modification. Transfer ownership when responsibility for the value should change.

## 5. Ownership-driven pipelines

Pipelines are particularly useful for understanding ownership-driven architecture.

A pipeline consists of components that perform operations in a defined sequence.

Consider an import system:

```text
Input Source
     |
     v
   Parser
     |
     v
  Validator
     |
     v
 Transformer
     |
     v
 Repository
```

Each stage has a distinct responsibility:

- The parser converts raw input into structured data.
- The validator checks domain requirements.
- The transformer produces the representation required by the next stage.
- The repository persists the resulting data.

We can express these transitions using owned values:

```rust
struct RawRecord {
    contents: String,
}

struct ParsedRecord {
    name: String,
    email: String,
}

struct ValidatedRecord {
    name: String,
    email: String,
}

fn parse(raw: RawRecord) -> Result<ParsedRecord, String> {
    let mut parts = raw.contents.split(',');

    let name = parts
        .next()
        .ok_or("Missing name")?
        .trim()
        .to_owned();

    let email = parts
        .next()
        .ok_or("Missing email")?
        .trim()
        .to_owned();

    Ok(ParsedRecord { name, email })
}

fn validate(record: ParsedRecord) -> Result<ValidatedRecord, String> {
    if record.name.is_empty() || !record.email.contains('@') {
        return Err("Invalid record".to_owned());
    }

    Ok(ValidatedRecord {
        name: record.name,
        email: record.email,
    })
}
```

Notice that the parser consumes `RawRecord` and produces `ParsedRecord`.

The validator consumes `ParsedRecord` and produces `ValidatedRecord`.

The stages do not need to share a mutable record. Each stage receives the value it is responsible for processing.

The types also communicate the progression of the data.

```text
RawRecord
    |
    v
ParsedRecord
    |
    v
ValidatedRecord
```

This is more than a sequence of function calls. It represents a sequence of responsibility changes.

The distinction between these types can also prevent a component from accidentally receiving data that has not passed the required processing stage.

We will explore this idea further in Chapter 49, The Type-State Pattern.

### Ownership does not require every stage to create a new representation

A pipeline does not always need different types.

If all stages operate on the same domain value, transferring that value between functions may be sufficient.

Likewise, a stage may borrow the value for validation and return a result describing whether it passed.

The choice depends on what the stage actually changes and what guarantees the next stage needs.

Do not introduce new types merely to make a pipeline look sophisticated.

## 6. Ownership reduces aliasing

Aliasing occurs when multiple references or pointers can access the same underlying data.

Aliasing is not automatically dangerous. Multiple immutable references are often useful and entirely appropriate.

The more difficult situation is uncontrolled mutable aliasing: multiple parts of a program can potentially modify the same state without a clear coordination mechanism.

Rust restricts this through its borrowing rules.

At a given time, a value can have multiple shared references or one exclusive mutable reference, subject to the relevant borrowing and lifetime rules.

This provides an important architectural opportunity.

If a component owns a value exclusively, it can modify that value without coordinating with other components that might simultaneously hold mutable references to it.

For example:

```rust
struct Pipeline;

impl Pipeline {
    fn run(&self, mut value: u64) -> u64 {
        value += 1;
        value
    }
}
```

The pipeline receives an owned integer, changes its local value, and returns it.

There is no shared mutable integer that other components need to coordinate around.

The example is small, but the principle becomes useful when designing:

- document-processing pipelines;
- request-processing systems;
- background job workers;
- message-processing services;
- transaction workflows;
- resource-management components.

### Exclusive ownership and synchronization

Synchronization mechanisms coordinate access to shared state.

For example, a mutex can ensure that only one thread accesses protected data at a time.

However, synchronization has costs:

- acquiring and releasing locks;
- possible contention between threads;
- lock ordering and deadlock considerations;
- more complicated failure and cancellation behavior;
- additional reasoning about shared state.

If the architecture can transfer ownership of a message or job to a single worker, a mutex may not be necessary for that particular data.

Consider:

```text
Producer
   |
   | transfers Job
   v
Worker
   |
   | owns and processes Job
   v
Completed Result
```

The worker owns the job while processing it.

The producer does not need to retain mutable access to the same job, and another worker cannot simultaneously own that same moved value.

This is one reason ownership and message-passing architectures work well together.

Chapter 33 introduced message passing and actor-based design. The connection is that messages can transfer ownership across component boundaries instead of requiring every component to access shared mutable state.

This does not eliminate all synchronization. Queues, channels, shared configuration, counters, and other coordination mechanisms may still need it.

The important point is to avoid synchronization where ownership transfer already provides the required exclusivity.

## 7. Ownership of resources, not just data

Ownership becomes even more valuable when components manage resources.

Consider:

- files;
- network connections;
- database transactions;
- temporary directories;
- locks;
- operating-system handles;
- GPU resources.

These are not ordinary pieces of data. They represent resources with lifecycles.

A component that owns a resource is responsible for ensuring that it is released appropriately.

Rust's `Drop` mechanism provides deterministic cleanup when an owned value goes out of scope.

For example, a file handle is closed when its owning file object is dropped.

This gives architecture an explicit resource-lifecycle model:

```text
Component creates resource
          |
          v
Component owns resource
          |
          v
Component uses resource
          |
          v
Ownership transferred or value dropped
          |
          v
Resource released
```

The exact cleanup behavior depends on the resource type, but the architectural principle remains the same.

If a database transaction belongs to a particular unit of work, for example, that unit of work should have a clearly defined responsibility for committing, rolling back, or otherwise finishing the transaction.

Passing references to a transaction through unrelated components without a clear lifecycle owner can make resource management harder to reason about.

This connects directly to the Repository and Unit-of-Work discussion in Chapter 36.

Ownership-driven design encourages us to ask not only who owns the data, but also who is responsible for the resources associated with that data.

We will examine resource lifecycles in more detail in Chapter 58.

## 8. When ownership is not the right answer

Ownership transfer is useful, but it is not a universal replacement for borrowing or shared ownership.

Consider a configuration object used by several independent services.

```text
             Configuration
              /    |    \
             v     v     v
          Service A B   C
```

If all three services only read the configuration, transferring ownership to one service would not necessarily make sense.

Each service needs access to the same logical data.

Borrowing may be sufficient when the services have compatible lifetimes. If they must independently own access to the same value, shared ownership may be appropriate.

Likewise, a large in-memory cache may be intentionally shared between components. Moving the entire cache from one component to another every time it is accessed would be a poor design.

The architectural question is not:

"Can I avoid sharing this value?"

It is:

"Does the system genuinely require multiple components to retain access to this resource independently?"

If the answer is yes, sharing may be the correct design.

Chapter 46 explores shared ownership and interior mutability, including `Rc`, `Arc`, `Cell`, and `RefCell`.

### A practical decision guide

| Situation | Likely design |
|---|---|
| Component only reads data temporarily | `&T` |
| Component temporarily modifies caller-owned data | `&mut T` |
| Component becomes responsible for a value | `T` |
| Two components need independent owned copies | `Clone`, if its cost and semantics are acceptable |
| Multiple components need shared ownership | `Rc<T>` or `Arc<T>`, depending on threading requirements |
| Shared mutation is genuinely required | A suitable interior-mutability or synchronization mechanism |

This is a starting point, not a rigid rule. Actual API design also depends on lifetimes, failure behavior, performance, and resource constraints.

## 9. Cloning can hide architectural problems

Cloning is a legitimate operation. The problem is using it automatically whenever the ownership model becomes inconvenient.

Imagine an import pipeline that repeatedly clones a large record:

```text
Original Record
      |
      +---- clone ----> Parser
      |
      +---- clone ----> Validator
      |
      +---- clone ----> Repository
```

The system may be doing unnecessary work simply because responsibility has not been clearly defined.

Before cloning, ask:

1. Does the receiving component really need an independent copy?
2. Could it borrow the value instead?
3. Should ownership move to the receiving component?
4. Does the value need to remain available to another component?
5. Is cloning cheap for this particular type?

Remember that `Clone` does not have one universal cost.

Cloning a small integer-like value is inexpensive. Cloning a large `Vec<T>` may allocate and duplicate many elements. Cloning an `Arc<T>` usually increments a reference count rather than duplicating the underlying value.

The meaning and cost of cloning depend on the type's implementation.

A useful design habit is to treat unexpected cloning in a data-processing pipeline as a question worth investigating.

Do not remove every clone blindly. Sometimes an independent copy is precisely what the architecture requires.

## 10. Ownership and error handling

Ownership decisions also affect failure paths.

Suppose a processing function consumes a record:

```rust
fn process(record: ParsedRecord) -> Result<ValidatedRecord, String> {
    if record.name.is_empty() {
        return Err("Name is required".to_owned());
    }

    Ok(ValidatedRecord {
        name: record.name,
        email: record.email,
    })
}
```

If validation fails, the consumed record is no longer available to the caller.

That may be completely acceptable. The caller might only need the error.

But consider a system that must retain the original record for diagnostics, retries, or audit logging.

There are several possible designs:

- Borrow the record during validation.
- Clone only the information needed for diagnostics.
- Return the original value as part of an error.
- Represent processing as a state transition that preserves the original input.

For example, an error type can carry the rejected record:

```rust
struct ValidationError {
    message: String,
    rejected: ParsedRecord,
}

fn validate(
    record: ParsedRecord,
) -> Result<ValidatedRecord, ValidationError> {
    if record.name.is_empty() {
        return Err(ValidationError {
            message: "Name is required".to_owned(),
            rejected: record,
        });
    }

    Ok(ValidatedRecord {
        name: record.name,
        email: record.email,
    })
}
```

The caller receives ownership of the rejected record through the error.

This illustrates an important principle: ownership transfer should account for both success and failure.

A function signature is part of the architecture because it determines what remains available after each outcome.

For more complex workflows, error handling may also involve compensation, rollback, retries, or durable state. Ownership alone does not provide transactional guarantees.

## 11. Trade-offs and design guidelines

Ownership-driven architecture has several benefits:

- **Clear responsibility:** Components have explicit ownership boundaries.
- **Reduced aliasing:** Exclusive ownership avoids uncontrolled shared mutation.
- **Simpler lifetimes:** Components need not retain references to data they should own.
- **Fewer synchronization requirements:** Ownership transfer can eliminate shared mutable access.
- **Predictable cleanup:** Owned resources have clear destruction points.
- **Explicit state transitions:** Function signatures reveal when responsibility changes.

There are also trade-offs:

- **Cloning can be expensive:** Duplicating large data structures may increase memory usage and processing time.
- **Ownership can be too restrictive:** Some resources genuinely need to be shared.
- **Consuming APIs can be inconvenient:** A caller may need to retain access to the original value.
- **Returning owned values can allocate:** Transformations that construct new buffers may have real costs.
- **Not every state change needs a new value:** Mutating through `&mut self` is often the simplest and most idiomatic approach.

A useful set of guidelines:

1. Prefer borrowing for temporary access.
2. Prefer mutable borrowing when the caller should retain ownership.
3. Transfer ownership when responsibility genuinely changes.
4. Avoid cloning merely to work around unclear ownership boundaries.
5. Share resources when multiple components genuinely need independent access.
6. Make resource cleanup responsibilities explicit.
7. Design error paths with ownership in mind.
8. Do not force every component into a consume-and-return pattern.

The goal is not to maximize moves. The goal is to make responsibility visible.

## 12. Common architectural mistakes

### Mistake 1: Treating every reference as a design improvement

References avoid transferring ownership, but they also introduce relationships between the lifetime of the referenced value and the component using it.

A reference is useful when temporary access is the actual requirement. It is not automatically better than an owned value.

### Mistake 2: Moving everything

Consuming values unnecessarily can make APIs harder to use.

A validator that only reads a document should not need to consume it.

### Mistake 3: Cloning to silence the borrow checker

A clone may make code compile while introducing unnecessary allocations or concealing a poorly defined ownership relationship.

Understand why the value needs to remain available before choosing to clone it.

### Mistake 4: Assuming ownership eliminates all concurrency problems

Ownership can eliminate shared mutable access to a particular value. It does not eliminate synchronization requirements for genuinely shared resources or coordination between independent tasks.

### Mistake 5: Confusing ownership with persistence

Owning a value in memory does not mean it is durably stored.

A component that owns a database record in memory is not automatically responsible for a committed database transaction. Persistence and transaction guarantees require their own design.

## 13. Exercises

### Exercise 1 — Convert shared mutable state to ownership transfer

Consider a pipeline in which three stages all receive mutable access to the same structure.

Redesign the pipeline so that each stage receives ownership, performs its operation, and returns the resulting value.

Explain which stages genuinely need ownership and which could use borrowing instead.

### Exercise 2 — Identify one unavoidable borrow

Find a system component that should borrow rather than own its input.

Explain:

- why it does not need ownership;
- whether it needs shared or mutable access;
- how long the borrow needs to remain valid;
- what would become more complicated if it took ownership.

### Exercise 3 — Measure a clone that could become a move

Create a processing pipeline that clones a large collection between stages.

Measure the cost of cloning it.

Then redesign the pipeline to transfer ownership where appropriate.

Compare memory usage and execution time. Do not assume that every clone should be removed; justify the final design.

### Exercise 4 — Ownership in an audit pipeline

A system imports database rows, validates them, and writes audit records.

Explain why transferring ownership of a row between processing stages can be useful.

Also explain when the original row might need to be retained for diagnostics or retry handling.

### Exercise 5 — Draw ownership arrows across an import system

Design an import system containing:

- a file reader;
- a parser;
- a validator;
- a transformer;
- a repository.

Draw arrows showing where ownership moves and where borrowing occurs.

For every boundary, explain why you selected that relationship.

### Exercise 6 — Resource ownership

Design a component that opens a file, reads its contents, and passes parsed records to another component.

Identify which component owns the file handle, which component owns the parsed records, and when each resource should be released.

Explain how the design changes if the file handle must remain open for the entire processing operation.

### Exercise 7 — Ownership and failure

Design a validation function that consumes a record but must return the rejected record when validation fails.

Explain why returning the original record inside an error can be preferable to cloning it before validation.

## Chapter summary

Ownership-driven architecture makes state, resource, and lifetime responsibilities explicit.

A component should borrow data when it only needs temporary access, use mutable borrowing when it needs temporary exclusive modification, and receive ownership when responsibility for a value genuinely changes.

Moving a value transfers ownership without necessarily copying its underlying data. This can simplify pipelines, reduce unnecessary cloning, and eliminate some forms of shared mutable state.

Ownership is also a concurrency and resource-management tool. A component with exclusive ownership can work on its state without coordinating mutable access with unrelated components. Resource ownership provides clear lifecycle boundaries and predictable cleanup.

However, ownership transfer is not a universal replacement for borrowing or shared ownership. Some systems genuinely require multiple components to access the same resource independently.

The central architectural principle is:

**Design around who is responsible for a value, not merely who needs to access it.**

### Connection to the next chapter

Ownership explains who is responsible for a value. Lifetimes explain how long references to that value remain valid.

Chapter 45, *Lifetimes and API Design*, builds on this distinction by examining how borrowed data can safely cross function and structure boundaries, how lifetime relationships become part of public APIs, and when returning owned data is a better design.