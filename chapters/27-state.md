# Chapter 27

# State: Letting Valid Transitions Govern Behavior

## Learning objectives

By the end of this chapter, you should be able to:

- model states and transitions explicitly;
- distinguish an object's current state from the operations it can perform;
- prevent invalid transitions and make illegal operations visible;
- implement state machines using Rust enums and pattern matching;
- use state objects when behaviour differs substantially between states;
- distinguish runtime state machines from compile-time type-state;
- understand terminal states, transition tables, and state persistence;
- test valid and invalid transitions systematically.

## 1. The document workflow

Consider a document management system.

A document begins as a draft. Once its author finishes writing, it can be submitted for review. A reviewer can approve it, allowing publication, or reject it, returning it to the draft stage.

After publication, the document can eventually be archived.

The workflow looks like this:

```text
                 +----------------+
                 |                |
                 v                |
              Draft               |
                 |                |
              Submit              |
                 |                |
                 v                |
              Review              |
               /   \              |
          Reject   Approve        |
             |       |            |
             |       v            |
             +---- Published     |
                       |          |
                    Archive      |
                       |          |
                       v          |
                    Archived ----+
```

The diagram describes more than a sequence of operations. It describes which operations are valid at each point in the document's lifecycle.

For example:

- A draft can be submitted.
- A document under review can be approved or rejected.
- A published document can be archived.
- An archived document cannot be submitted for review again through the ordinary workflow.

The important question is not simply whether a document has a particular status.

It is whether the requested operation is valid for its current status.

A naive implementation might use several independent Boolean fields:

```rust
struct Document {
    is_draft: bool,
    is_reviewing: bool,
    is_published: bool,
    is_archived: bool,
}
```

This introduces a problem: nothing prevents contradictory combinations.

A document could accidentally have both `is_published` and `is_archived` set to `true`. It could also have all four fields set to `false`.

Those combinations do not represent meaningful document states.

The system needs a representation in which the possible states are explicit.

## 2. What is the State pattern?

The State pattern allows an object's behaviour to depend on its current state.

Instead of scattering state-dependent conditions throughout an application, the design makes the state and its valid transitions explicit.

There are three important concepts:

**State:** the current condition of an object.

**Transition:** a permitted movement from one state to another.

**Behaviour:** the operations that are available or produce different results depending on the current state.

For example:

```text
Current state: Draft
Operation: Submit
Result: Review

Current state: Review
Operation: Approve
Result: Published

Current state: Published
Operation: Archive
Result: Archived
```

The State pattern is particularly useful when:

- an object has a meaningful lifecycle;
- operations are valid only in particular states;
- behaviour changes substantially between states;
- transitions need to be controlled and tested;
- the number of state-dependent conditions is becoming difficult to manage.

The central design goal is to make invalid transitions difficult to perform and easy to detect.

## 3. Runtime state machines with Rust enums

Rust enums are often the simplest way to represent a finite set of mutually exclusive states.

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DocumentState {
    Draft,
    Review,
    Published,
    Archived,
}
```

A document can now have exactly one of these states.

```rust
#[derive(Debug)]
struct Document {
    state: DocumentState,
    text: String,
}
```

The state is represented by one value rather than several independent Boolean fields.

Rust's exhaustive pattern matching is particularly useful here.

When matching an enum, the compiler checks that all possible variants are handled unless a wildcard or other pattern makes the match exhaustive.

This means that adding another state can expose places in the program where the new state has not yet been considered.

### 3.1 Defining transitions

Now define the operations that move a document between states.

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DocumentState {
    Draft,
    Review,
    Published,
    Archived,
}

#[derive(Debug)]
struct Document {
    state: DocumentState,
}

impl Document {
    fn submit(&mut self) -> Result<(), &'static str> {
        match self.state {
            DocumentState::Draft => {
                self.state = DocumentState::Review;
                Ok(())
            }
            _ => Err("only drafts can be submitted"),
        }
    }

    fn approve(&mut self) -> Result<(), &'static str> {
        match self.state {
            DocumentState::Review => {
                self.state = DocumentState::Published;
                Ok(())
            }
            _ => Err("only documents under review can be approved"),
        }
    }

    fn reject(&mut self) -> Result<(), &'static str> {
        match self.state {
            DocumentState::Review => {
                self.state = DocumentState::Draft;
                Ok(())
            }
            _ => Err("only documents under review can be rejected"),
        }
    }

    fn archive(&mut self) -> Result<(), &'static str> {
        match self.state {
            DocumentState::Published => {
                self.state = DocumentState::Archived;
                Ok(())
            }
            _ => Err("only published documents can be archived"),
        }
    }
}
```

Example:

```rust
fn main() {
    let mut document = Document {
        state: DocumentState::Draft,
    };

    document.submit().unwrap();
    document.approve().unwrap();
    document.archive().unwrap();

    assert_eq!(document.state, DocumentState::Archived);
}
```

The transition methods enforce the workflow.

Calling `approve()` on a draft returns an error instead of silently changing the document into an invalid state.

This is runtime validation: the program determines whether an operation is valid by examining the object's current state.

### 3.2 Why return an error?

Consider two possible designs:

```rust
fn approve(&mut self) {
    // Attempt transition.
}
```

And:

```rust
fn approve(&mut self) -> Result<(), TransitionError> {
    // Attempt transition.
}
```

The second communicates something important through its type: approval can fail.

The caller must either handle the error or explicitly choose to ignore it.

For domain-oriented code, a custom error is usually clearer than a string:

```rust
#[derive(Debug, PartialEq, Eq)]
enum TransitionError {
    InvalidTransition {
        from: DocumentState,
        operation: &'static str,
    },
}
```

An approval method can then return:

```rust
Result<(), TransitionError>
```

This gives callers structured information that can be logged, displayed, tested, or translated into an API response.

A transition error should explain why the requested operation was invalid, rather than merely reporting that something went wrong.

## 4. Making transitions explicit

As a workflow becomes more complicated, individual transition methods can become repetitive.

An alternative is to define the transition rules in one place.

For example:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum DocumentState {
    Draft,
    Review,
    Published,
    Archived,
}

#[derive(Debug, Clone, Copy)]
enum DocumentEvent {
    Submit,
    Approve,
    Reject,
    Archive,
}

impl DocumentState {
    fn transition(
        self,
        event: DocumentEvent,
    ) -> Option<DocumentState> {
        match (self, event) {
            (Self::Draft, DocumentEvent::Submit) => {
                Some(Self::Review)
            }

            (Self::Review, DocumentEvent::Approve) => {
                Some(Self::Published)
            }

            (Self::Review, DocumentEvent::Reject) => {
                Some(Self::Draft)
            }

            (Self::Published, DocumentEvent::Archive) => {
                Some(Self::Archived)
            }

            _ => None,
        }
    }
}
```

The state and requested event together determine the next state.

This is a transition function:

\[
T(\text{current state}, \text{event}) = \text{next state}
\]

If no transition exists for a particular combination, the operation is invalid.

For example:

```text
T(Draft, Submit)       = Review
T(Draft, Approve)      = Invalid
T(Review, Approve)     = Published
T(Review, Reject)      = Draft
T(Published, Archive)  = Archived
T(Archived, Submit)    = Invalid
```

This makes the state machine easier to inspect because its rules are concentrated in one location.

A document can apply the transition function:

```rust
impl Document {
    fn apply(
        &mut self,
        event: DocumentEvent,
    ) -> Result<(), TransitionError> {
        match self.state.transition(event) {
            Some(next_state) => {
                self.state = next_state;
                Ok(())
            }

            None => Err(TransitionError::InvalidTransition {
                from: self.state,
                operation: "requested event",
            }),
        }
    }
}
```

The example uses a generic operation description to keep the transition function focused. A more complete implementation can include the event itself in `TransitionError`.

### 4.1 Transition tables

A transition table is a useful way to document and review a state machine.

| Current state | Event | Next state |
|---|---|---|
| Draft | Submit | Review |
| Review | Approve | Published |
| Review | Reject | Draft |
| Published | Archive | Archived |
| Draft | Approve | Invalid |
| Published | Submit | Invalid |
| Archived | Submit | Invalid |
| Archived | Archive | Invalid |

This table is also a testing specification.

Every listed transition should be checked. Every combination not permitted by the design should be rejected.

For larger workflows, a transition table can be easier to review than a large collection of nested conditions.

### 4.2 State invariants

A state machine does not only describe which state comes next. It can also express rules that must remain true within each state.

For example:

- A published document must have an approval record.
- An archived document must have an archive timestamp.
- A document under review must have an assigned reviewer.

These are state invariants.

A simple enum may represent the status but fail to represent the data required by that status.

This design:

```rust
struct Document {
    state: DocumentState,
    reviewer: Option<String>,
    approval_record: Option<String>,
    archived_at: Option<u64>,
}
```

permits combinations that may be invalid.

For instance, a document could be `Published` while `approval_record` is `None`.

One solution is to validate the invariant during transitions. Another is to use an enum whose variants contain the data associated with each state.

```rust
enum DocumentState {
    Draft,

    Review {
        reviewer: String,
    },

    Published {
        approval_record: String,
    },

    Archived {
        approval_record: String,
        archived_at: u64,
    },
}
```

Now the data required by each state is stored inside that state.

A `Published` value cannot exist without an approval record, assuming construction is controlled.

This is an important Rust design technique: use the type structure to represent valid combinations instead of relying entirely on runtime checks.

## 5. State objects

Enums are excellent when states are simple and the number of variants is manageable.

However, imagine a connection manager.

A network connection may be:

- Closed.
- Connecting.
- Connected.
- Closing.
- Failed.

Each state might have significantly different behaviour.

For example:

- A closed connection cannot send data.
- A connecting connection may accept configuration but cannot transmit application data.
- A connected connection can send and receive.
- A closing connection should reject new application operations.

When state-specific behaviour becomes substantial, separate state objects can provide a cleaner design.

This is another implementation of the State pattern.

### 5.1 Defining a state interface

```rust
trait ConnectionState {
    fn send(
        &mut self,
        payload: &[u8],
    ) -> Result<(), &'static str>;
}
```

Each concrete state implements the same interface.

```rust
struct Closed;

impl ConnectionState for Closed {
    fn send(
        &mut self,
        _: &[u8],
    ) -> Result<(), &'static str> {
        Err("connection is closed")
    }
}
```

A connected state could implement the operation differently:

```rust
struct Connected;

impl ConnectionState for Connected {
    fn send(
        &mut self,
        payload: &[u8],
    ) -> Result<(), &'static str> {
        println!("Sending {} bytes", payload.len());
        Ok(())
    }
}
```

The two state objects share an interface, but their behaviour differs.

### 5.2 A context holding a state object

The object whose behaviour changes is often called the context.

It holds the current state and delegates operations to it.

A simplified implementation can use a trait object:

```rust
struct Connection {
    state: Box<dyn ConnectionState>,
}

impl Connection {
    fn send(
        &mut self,
        payload: &[u8],
    ) -> Result<(), &'static str> {
        self.state.send(payload)
    }
}
```

The connection does not need to know whether the current state is `Closed` or `Connected`.

It delegates the operation to the state object.

To change state, the context replaces the boxed value:

```rust
impl Connection {
    fn close(&mut self) {
        self.state = Box::new(Closed);
    }

    fn connect(&mut self) {
        self.state = Box::new(Connected);
    }
}
```

This is an intentionally simplified example. It allows transitions directly through context methods and does not model intermediate connection states or connection resources.

A more complete state-object design might let each state decide which transitions it permits, or return a transition result that the context applies.

### 5.3 What state objects provide

State objects are useful when each state owns substantial behaviour.

Instead of a single object containing a large match statement, behaviour is distributed across smaller implementations.

This can make state-specific logic easier to extend and test.

However, the design introduces additional costs:

- More types and implementations.
- Dynamic dispatch when using trait objects.
- More complicated ownership and resource transfer.
- More difficult serialization of arbitrary state objects.
- More coordination when transitions require replacing the current state.

State objects are not automatically better than enums.

If each state only changes a small condition or one return value, an enum and a match are usually clearer.

## 6. Runtime state versus compile-time type-state

So far, the document's state has been represented as a value.

The program can create a document at runtime and determine which operations are valid by inspecting its state.

This is runtime state.

Rust also supports another approach: encode state in the type itself.

This technique is called type-state.

Instead of representing the current state as a field, the type of the document communicates its state.

### 6.1 The type-state approach

```rust
use std::marker::PhantomData;

struct Draft;
struct Published;

struct TypedDocument<S> {
    text: String,
    state: PhantomData<S>,
}
```

`TypedDocument<S>` is generic over a state marker type.

The marker types `Draft` and `Published` do not need to contain any data. They distinguish different document types at compile time.

Now define operations only for the appropriate type:

```rust
impl TypedDocument<Draft> {
    fn new(text: String) -> Self {
        Self {
            text,
            state: PhantomData,
        }
    }

    fn publish(self) -> TypedDocument<Published> {
        TypedDocument {
            text: self.text,
            state: PhantomData,
        }
    }
}
```

The `publish` operation exists only for `TypedDocument<Draft>`.

After publishing, the returned value has the type `TypedDocument<Published>`.

The original draft value was consumed by the operation because `self` is passed by value.

This means the caller cannot continue using the same draft value after publishing it.

Example:

```rust
fn main() {
    let draft = TypedDocument::<Draft>::new(
        "A document".to_owned(),
    );

    let published = draft.publish();

    // `published` is now TypedDocument<Published>.
}
```

Attempting to call `publish()` again on the published value will fail to compile because no such method is implemented for `TypedDocument<Published>`.

The compiler enforces the transition.

### 6.2 Why PhantomData?

`PhantomData<S>` tells the compiler that the type logically carries a relationship with `S`, even though it stores no ordinary runtime value of that type.

In this example, the marker distinguishes the state of the document without requiring a runtime `state` field.

It is not a runtime state variable.

It is part of the type-level representation.

This gives us a useful distinction:

| Runtime enum state | Type-state |
|---|---|
| State is stored as a value | State is encoded in the type |
| State can be inspected at runtime | State is known through static types |
| Suitable for external state and dynamic workflows | Suitable for controlled compile-time workflows |
| Invalid operations return runtime errors | Invalid method calls can fail to compile |
| Usually easier to serialize | Type information is not automatically persisted |

### 6.3 Type-state and ownership

The previous example consumes `self` during the transition.

That is intentional.

Suppose publishing did not consume the draft:

```rust
fn publish(&self) -> TypedDocument<Published>
```

The caller could retain the original draft and publish it repeatedly.

That might be acceptable for some domains, but it would not model a one-way ownership transition.

Consuming `self` expresses a stronger rule: the old state is replaced by the new state.

This is where Rust ownership becomes especially useful in API design.

A state transition can be represented as a transformation that consumes one valid value and produces another.

\[
\text{TypedDocument<Draft>}
\rightarrow
\text{TypedDocument<Published>}
\]

The type system then prevents ordinary code from using the old value after the transition.

### 6.4 When type-state is not appropriate

Type-state is powerful, but it is not a replacement for every runtime state machine.

Consider a document loaded from a database.

Its state might be determined by an external record:

```text
document_id = 1042
state = Published
```

The program does not know the document's state until it reads the database.

It cannot simply assume every loaded document is a `TypedDocument<Draft>`.

Other challenges include:

- A collection may contain documents in different states.
- State may change because of external events.
- The workflow may contain a large number of possible states.
- A network response may determine the next state.
- The application may need to deserialize a state value.

In these situations, runtime state is usually the more natural representation.

Type-state is most effective when the lifecycle is controlled by the program and the compiler can meaningfully enforce the permitted sequence.

## 7. State machines and external systems

Real applications often interact with databases, APIs, queues, and other processes.

These systems introduce a distinction between an object's in-memory state and its persisted state.

Imagine a document service that performs this workflow:

1. Read a document from a database.
2. Check that it is in the `Review` state.
3. Approve it.
4. Store `Published` in the database.

A simple in-memory check is not enough if multiple requests can modify the same document concurrently.

For example:

```text
Request A reads: Review
Request B reads: Review

Request A approves document
Request B rejects document

Both requests attempt to save a new state
```

The result may depend on which update reaches the database last.

This is a concurrency problem, not simply an enum problem.

The application may need:

- Database transactions.
- Optimistic concurrency using a version number.
- Row-level locking.
- Conditional updates.
- Explicit conflict handling.

### 7.1 Optimistic concurrency

A version number can help detect whether the state changed after it was read.

For example:

```text
Document:
    state = Review
    version = 7
```

A request attempts to publish the document only if its current version is still 7.

Conceptually:

```sql
UPDATE documents
SET state = 'Published',
    version = 8
WHERE id = 1042
  AND state = 'Review'
  AND version = 7;
```

If another request has already changed the document, the condition will no longer match.

The application can detect that no row was updated and report a concurrency conflict.

This is important because an in-memory state machine governs the logic within one execution context. It does not automatically protect a persisted object from concurrent modifications elsewhere.

### 7.2 State and event history

Sometimes storing only the current state is not enough.

Consider a document that is currently published.

A user might need to know:

- Who submitted it?
- Who approved it?
- When was it published?
- Was it rejected previously?
- Who archived it?

The current state answers what the document is now.

A transition history answers how it arrived there.

An audit record might look like:

```text
Draft -> Review
Actor: User 17
Time: 10:15

Review -> Published
Actor: Reviewer 42
Time: 11:30

Published -> Archived
Actor: Administrator 3
Time: 16:45
```

The application can store these transitions alongside the current state.

This is not automatically event sourcing.

A transition audit log simply records important state changes. Event sourcing is a broader persistence architecture in which events are treated as the authoritative record from which current state can be reconstructed.

The distinction matters: a system can have a perfectly good state machine without adopting event sourcing.

## 8. Terminal states and lifecycle completion

Some states represent the end of a particular lifecycle.

In the document example, `Archived` is treated as terminal.

A terminal state has no permitted outgoing transitions within the defined workflow.

```text
Draft -> Review -> Published -> Archived
             |
             +-> Draft
```

Once a document reaches `Archived`, ordinary operations cannot move it back to `Draft` or `Published`.

This is a domain rule.

It should not be implemented merely because the developer forgot to add another transition.

Terminal states are common in:

- Completed payments.
- Cancelled orders.
- Closed accounts.
- Finished jobs.
- Expired sessions.
- Finalised workflows.

However, terminal does not necessarily mean that no operation can ever be performed on the object.

An archived document might still be readable, exported, or deleted by an administrator.

The important distinction is between:

- changing the lifecycle state;
- performing operations that do not change the lifecycle state.

A state machine should model the domain's actual rules rather than assume that every operation becomes impossible after a terminal state.

## 9. Testing state machines

State machines are particularly suitable for systematic testing because their transitions can be enumerated.

Instead of testing only a successful workflow, test every permitted and forbidden transition.

### 9.1 Testing valid transitions

For the document workflow:

```rust
#[test]
fn draft_can_be_submitted() {
    let mut document = Document {
        state: DocumentState::Draft,
    };

    assert!(document.submit().is_ok());
    assert_eq!(document.state, DocumentState::Review);
}

#[test]
fn review_can_be_approved() {
    let mut document = Document {
        state: DocumentState::Review,
    };

    assert!(document.approve().is_ok());
    assert_eq!(document.state, DocumentState::Published);
}
```

These tests verify both the operation's result and the resulting state.

### 9.2 Testing invalid transitions

```rust
#[test]
fn draft_cannot_be_approved() {
    let mut document = Document {
        state: DocumentState::Draft,
    };

    assert!(document.approve().is_err());
    assert_eq!(document.state, DocumentState::Draft);
}
```

The second assertion is important.

An invalid operation should not accidentally modify the object's state.

### 9.3 Testing terminal states

```rust
#[test]
fn archived_document_cannot_be_submitted() {
    let mut document = Document {
        state: DocumentState::Archived,
    };

    assert!(document.submit().is_err());
    assert_eq!(document.state, DocumentState::Archived);
}
```

This verifies that the terminal-state rule is enforced.

### 9.4 Transition-table testing

For a larger state machine, manually writing every test can become repetitive.

A transition table can serve as test input.

Conceptually:

```rust
let cases = [
    (DocumentState::Draft, DocumentEvent::Submit, Some(DocumentState::Review)),
    (DocumentState::Review, DocumentEvent::Approve, Some(DocumentState::Published)),
    (DocumentState::Review, DocumentEvent::Reject, Some(DocumentState::Draft)),
    (DocumentState::Published, DocumentEvent::Archive, Some(DocumentState::Archived)),
];
```

Each case can be evaluated against the transition function.

Additional cases should verify invalid combinations.

The objective is to cover:

- Every valid transition.
- Every forbidden transition that matters to the domain.
- Terminal states.
- State invariants.
- Repeated operations.
- Concurrency conflicts where persistence is involved.

For complex systems, property-based testing can generate combinations of operations and check that invariants always hold.

For example, no sequence of operations should produce a published document without an approval record.

## 10. Choosing the right implementation

There is no single implementation that fits every state machine.

| Approach | Best suited for | Main cost |
|---|---|---|
| Enum and match | Small and medium runtime workflows | State-dependent logic can grow |
| Transition table | Explicit and reviewable transition rules | Table can become large |
| Trait-based state objects | Substantial state-specific behaviour | More types and ownership complexity |
| Type-state | Compile-time controlled lifecycles | Less flexible for external runtime state |

A practical selection process:

**Choose an enum when:**

- The set of states is finite.
- The state can be represented as a value.
- Most states differ only in a few permitted operations.
- Exhaustive matching is useful.

**Choose state objects when:**

- Each state has substantial independent behaviour.
- State-specific implementations are easier to understand separately.
- Dynamic replacement of behaviour is required.

**Choose type-state when:**

- The lifecycle is controlled at compile time.
- Operations should be unavailable until prerequisites are satisfied.
- Consuming one state and producing another makes sense.
- Runtime flexibility is not the primary requirement.

**Choose an explicit transition table when:**

- The workflow has many transitions.
- The rules need to be reviewed independently.
- Testing transition coverage is important.
- The transition logic should be separated from side effects.

These techniques can also be combined. For example, an enum can represent runtime state while a transition table determines which events are permitted.

## 11. State versus related patterns

State is often confused with Strategy because both can use traits and interchangeable implementations.

Their intentions are different.

### State versus Strategy

**State** changes behaviour according to an object's current lifecycle state.

For example:

```text
Connection is Closed
    -> sending data is rejected

Connection is Connected
    -> sending data is allowed
```

**Strategy** selects an interchangeable algorithm for an operation.

For example:

```text
Shipping fee:
    -> Standard calculation
    -> Flat-rate calculation
```

The distinction is not whether a trait is involved. Both patterns can use traits.

The distinction is why the implementation is being selected.

State models a lifecycle and its transitions. Strategy models a choice between algorithms.

### State versus Observer

State determines what an object can do now.

Observer informs interested components that something has changed.

For example:

```text
Order:
    Pending -> Shipped
```

A State implementation governs whether the transition is valid.

An Observer notification might then announce `OrderShipped` to other components.

They solve different parts of the same workflow and can be used together.

### State versus Command

Command represents a request as an object or value.

State determines whether that request is valid in the current condition.

For example, `PublishDocument` could be represented as a command. The document state machine decides whether publishing is currently permitted.

These patterns can complement each other without being interchangeable.

## 12. Common mistakes

### 12.1 Using unrelated Boolean flags

Several Boolean fields can represent combinations that should never exist.

Prefer an enum when the states are mutually exclusive.

### 12.2 Allowing transitions from anywhere

If every method can assign any state, the state machine is only a collection of labels.

Keep transition rules explicit and enforce them through controlled methods.

### 12.3 Confusing state with stored data

A document's state may require associated information, such as a reviewer or approval record.

Represent state-specific data alongside the state rather than relying on unrelated optional fields that can contradict each other.

### 12.4 Using type-state for externally controlled workflows

A document loaded from a database may have a state determined by external data.

Trying to encode every runtime possibility into compile-time generic types can make the API unnecessarily complicated.

Use type-state where the compiler can genuinely enforce a controlled sequence.

### 12.5 Creating state objects for trivial differences

A separate struct for every state is not automatically good design.

If the behaviour is simple, an enum and match can be easier to understand and maintain.

### 12.6 Ignoring concurrent transitions

A correct in-memory state machine does not guarantee that concurrent database updates are safe.

Use appropriate transaction and concurrency-control mechanisms at persistence boundaries.

### 12.7 Treating a terminal state as an entirely unusable object

A completed or archived object may still support read-only operations.

Model the lifecycle rules accurately rather than disabling every possible operation.

## 13. Exercises

### Exercise 1 — Extend the document workflow

Add the following transitions:

- Draft to Review through submission.
- Review to Draft through rejection.
- Review to Published through approval.
- Published to Archived through archiving.

Then add an explicit restoration operation if your domain permits archived documents to be restored.

Explain whether restoration should be a normal transition or a privileged administrative operation.

### Exercise 2 — Build a vending machine state machine

Model a vending machine with these states:

- Idle.
- PaymentReceived.
- Dispensing.
- OutOfStock.

Define operations for:

- Inserting payment.
- Selecting a product.
- Dispensing a product.
- Refunding payment.

Prevent invalid operations, such as dispensing without payment or selecting an unavailable product.

Decide what should happen when a product becomes unavailable after payment has been received.

### Exercise 3 — Implement an exhaustive transition table

Create an enum for a job-processing system:

- Queued.
- Running.
- Completed.
- Failed.
- Cancelled.

Define valid transitions and implement a single transition function.

Make sure that completed and cancelled jobs cannot accidentally return to the queued state.

### Exercise 4 — Compare enum and type-state

Implement a small document workflow twice:

1. Using an enum for runtime state.
2. Using generic marker types for compile-time state.

Compare:

- How invalid transitions are handled.
- How values are stored.
- How state is serialized.
- How easy it is to store mixed-state documents in a collection.
- How much flexibility each approach provides.

### Exercise 5 — Test every illegal transition

Create tests for every forbidden document transition.

Check that:

- The operation returns an error.
- The original state remains unchanged.
- State-specific data remains valid.
- Terminal states remain terminal.

### Exercise 6 — Add state-specific data

Extend the document model so that:

- A document under review has an assigned reviewer.
- A published document has an approval record.
- An archived document has an archive timestamp.

Choose between a struct containing optional fields and an enum whose variants contain their required data.

Explain which representation makes invalid combinations harder to construct.

### Exercise 7 — Handle concurrent transitions

Imagine two requests attempting to approve and reject the same document at nearly the same time.

Describe how an in-memory state check could be insufficient when both requests operate on independently loaded copies.

Design a database-level solution using transactions, conditional updates, or optimistic concurrency.

Explain how the application should report a conflict.

## Chapter summary

The State pattern makes an object's lifecycle and state-dependent behaviour explicit.

Rust provides several ways to implement it:

- Enums represent mutually exclusive runtime states.
- Pattern matching makes transition rules visible and benefits from exhaustive checking.
- Transition functions centralise the relationship between the current state, an event, and the next state.
- State objects separate substantial state-specific behaviour.
- Type-state encodes permitted operations into types and allows the compiler to reject invalid sequences.

Runtime state is generally the better fit when the current state comes from external data or can change dynamically. Type-state is useful when the lifecycle is controlled by the program and compile-time guarantees are valuable.

A state machine should also account for invariants, terminal states, concurrency, persistence, and testing.

**The central principle is that an object's behaviour should reflect its valid state, and its transitions should enforce the rules of its lifecycle.**