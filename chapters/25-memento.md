# Chapter 25

# Memento: Capturing State as a Recoverable Snapshot

## Learning objectives

By the end of this chapter, you should be able to:

- Explain the purpose and structure of the Memento pattern.
- Capture an object's state without exposing its internal representation.
- Distinguish the originator, memento, and caretaker responsibilities.
- Implement snapshot creation and restoration using Rust ownership and types.
- Design undo and redo histories.
- Compare full snapshots, incremental snapshots, and copy-on-write strategies.
- Serialize snapshots while accounting for schema evolution.
- Understand the difference between restoring in-memory state and rolling back external side effects.
- Evaluate memory, performance, and consistency trade-offs.

---

## 1. The editor that needs undo

Imagine working on a text editor.

You write:

```text
The first version of my document.
```

Then you replace it with:

```text
The second version of my document.
```

After making the change, you realize the first version was better.

You press **Undo**.

The editor restores the earlier document.

This sounds straightforward, but consider what the editor needs to preserve.

A document might contain:

- Text content.
- Cursor position.
- Selection range.
- Formatting information.
- Undo history.
- Metadata.
- Other editor-specific state.

Restoring only the text may not restore the user's actual working context.

For example, suppose the cursor was positioned halfway through a document before a modification. If undo restores the text but places the cursor at the end, the document content is recovered, but the complete editing state is not.

The editor needs a way to capture a meaningful representation of its state and restore it later.

A straightforward implementation might clone the entire document whenever a modification occurs.

```rust
#[derive(Clone, Debug)]
struct Document {
    text: String,
    cursor: usize,
}

fn main() {
    let mut document = Document {
        text: "one".to_owned(),
        cursor: 3,
    };

    let previous = document.clone();

    document.text = "two".to_owned();
    document.cursor = 3;

    document = previous;

    assert_eq!(document.text, "one");
}
```

This works for a small example.

However, the approach creates several design questions:

1. Should another component be allowed to access every field in the snapshot?
2. What happens when the document's internal representation changes?
3. Who decides how many previous states to retain?
4. Should the history manager understand the document's internal structure?
5. What happens when a document becomes very large?
6. Can a snapshot be stored on disk and restored after restarting the application?

These questions motivate the Memento pattern.

---

## 2. The Memento pattern

The Memento pattern captures and preserves an object's internal state so that it can be restored later, without exposing the object's implementation details to the component responsible for retaining that state.

It has three primary participants.

| Participant | Responsibility |
|---|---|
| Originator | Owns the state and knows how to capture and restore it |
| Memento | Represents a captured state |
| Caretaker | Retains mementos and decides when to request restoration |

For the text editor:

- The `Document` is the originator.
- `DocumentSnapshot` is the memento.
- `DocumentHistory` is the caretaker.

The relationship looks like this:

```text
                 ┌──────────────────┐
                 │    Caretaker     │
                 │                  │
                 │ Stores snapshots │
                 └────────┬─────────┘
                          │
                    Retains snapshot
                          │
                          ▼
                 ┌──────────────────┐
                 │     Memento      │
                 │                  │
                 │ Captured state   │
                 └────────┬─────────┘
                          │
                  Created / restored
                          │
                          ▼
                 ┌──────────────────┐
                 │    Originator    │
                 │                  │
                 │ Owns real state  │
                 │ Creates snapshot │
                 │ Restores state   │
                 └──────────────────┘
```

The important separation is that the caretaker does not need to understand how the originator represents its state.

It only needs to retain the memento and give it back when restoration is requested.

The originator remains responsible for interpreting that memento.

### Why hide the snapshot representation?

Suppose the caretaker directly stores a public structure:

```rust
struct DocumentSnapshot {
    text: String,
    cursor: usize,
}
```

The caretaker can now inspect and modify the snapshot's fields.

That creates unnecessary knowledge of the document's internal representation.

If the document later changes its representation to use a rope, piece table, or another text-storage structure, the caretaker may need to change as well.

The Memento pattern aims to avoid this dependency.

The caretaker should know that it has a snapshot, not how the snapshot works.

---

## 3. Implementing Memento in Rust

Rust provides a natural way to express this separation using private fields and separate types.

Let's build the editor incrementally.

### 3.1 The originator

First, define the document.

```rust
#[derive(Debug)]
struct Document {
    text: String,
    cursor: usize,
}
```

The fields are private.

Other components cannot directly modify the document's internal state.

The document exposes methods that preserve its invariants.

For example:

```rust
impl Document {
    fn new(text: impl Into<String>) -> Self {
        let text = text.into();
        let cursor = text.len();

        Self { text, cursor }
    }

    fn text(&self) -> &str {
        &self.text
    }

    fn cursor(&self) -> usize {
        self.cursor
    }

    fn replace(&mut self, text: impl Into<String>) {
        self.text = text.into();
        self.cursor = self.text.len();
    }
}
```

The cursor is represented as a byte offset into the string.

This is an important detail in Rust: a `String` uses UTF-8, so not every byte position is a valid character boundary.

For this introductory example, replacing text moves the cursor to the end, which is always a valid boundary.

A more complete editor would need methods that validate cursor positions using `str::is_char_boundary`, or use a different cursor representation.

### 3.2 The memento

Now define the snapshot:

```rust
#[derive(Clone, Debug)]
struct DocumentSnapshot {
    text: String,
    cursor: usize,
}
```

The snapshot contains the information necessary to restore the document.

It is a separate type from `Document`.

This distinction is valuable because the document and its snapshot do not have to expose identical APIs.

The document might eventually contain:

- Internal caches.
- File handles.
- Rendering state.
- Temporary buffers.
- Synchronization primitives.

Not all of those necessarily belong in a snapshot.

A snapshot should capture the state required for restoration, not blindly duplicate every implementation detail.

### 3.3 Capturing state

The originator creates its own snapshot.

```rust
impl Document {
    fn snapshot(&self) -> DocumentSnapshot {
        DocumentSnapshot {
            text: self.text.clone(),
            cursor: self.cursor,
        }
    }
}
```

The method has an immutable reference to the document.

It does not modify the original state.

The `String` is cloned, creating an independent owned copy.

This is a full snapshot: it captures the entire text and cursor position represented by this example.

### 3.4 Restoring state

The originator also controls restoration.

```rust
impl Document {
    fn restore(&mut self, snapshot: DocumentSnapshot) {
        self.text = snapshot.text;
        self.cursor = snapshot.cursor;
    }
}
```

Notice that the snapshot is consumed.

After restoration, the caller no longer owns that particular snapshot value.

This is a useful ownership decision when the snapshot is intended for one-time restoration.

If the same snapshot must be restored repeatedly, the caller can clone it before passing it to `restore`, or the API can accept a reference and clone the necessary state.

The correct choice depends on the history model.

### 3.5 Using the snapshot

```rust
fn main() {
    let mut document = Document::new("one");

    let snapshot = document.snapshot();

    document.replace("two");

    assert_eq!(document.text(), "two");

    document.restore(snapshot);

    assert_eq!(document.text(), "one");
    assert_eq!(document.cursor(), 3);
}
```

The caretaker is not yet present, but the core Memento mechanism is complete.

The document knows how to capture and restore its state.

The snapshot carries that state.

The next step is deciding where snapshots should be stored.

---

## 4. The caretaker: managing history

A snapshot alone does not provide undo functionality.

It only makes restoration possible.

An undo system needs a component responsible for retaining previous snapshots and deciding which one should be restored.

This is the caretaker.

Let's introduce `DocumentHistory`.

```rust
#[derive(Default)]
struct DocumentHistory {
    snapshots: Vec<DocumentSnapshot>,
}
```

The history stores snapshots in a vector.

It does not need to understand the meaning of the document's text or cursor.

It only retains values of type `DocumentSnapshot`.

### Recording a checkpoint

```rust
impl DocumentHistory {
    fn checkpoint(&mut self, document: &Document) {
        self.snapshots.push(document.snapshot());
    }
}
```

Before a potentially destructive modification, the application records the current document state.

### Undo

```rust
impl DocumentHistory {
    fn undo(&mut self, document: &mut Document) -> bool {
        match self.snapshots.pop() {
            Some(snapshot) => {
                document.restore(snapshot);
                true
            }
            None => false,
        }
    }
}
```

If a snapshot exists, the caretaker removes the most recent one and gives it to the originator.

If no snapshot exists, undo cannot proceed.

### Complete example

```rust
fn main() {
    let mut document = Document::new("first version");
    let mut history = DocumentHistory::default();

    history.checkpoint(&document);

    document.replace("second version");

    history.checkpoint(&document);

    document.replace("third version");

    assert_eq!(document.text(), "third version");

    history.undo(&mut document);

    assert_eq!(document.text(), "second version");

    history.undo(&mut document);

    assert_eq!(document.text(), "first version");
}
```

This is a basic undo history.

The caretaker stores snapshots without directly modifying their contents.

The originator remains responsible for restoration.

### A subtle point about checkpoint timing

The example records snapshots before modifications.

Another design might record the state after each successful modification.

Both can work, but the history semantics must be consistent.

For example, if a checkpoint is recorded before every edit, the most recent snapshot represents the state immediately before that edit.

Undo then restores the previous state.

The application should define exactly when checkpoints are created:

- Before a user edit.
- After a successful command.
- At transaction boundaries.
- After a group of related edits.
- At periodic intervals.

Checkpoint timing is part of the history model, not a detail that should be left accidental.

---

## 5. Undo and redo are different operations

A simple history with one stack supports undo, but a full editor commonly supports both undo and redo.

Redo means reapplying a state that was previously undone.

This requires tracking two histories:

- Undo history.
- Redo history.

A simplified structure looks like this:

```text
           New modification
                  │
                  ▼
              Undo stack
                  │
                Undo
                  │
                  ▼
              Redo stack
                  │
                Redo
                  │
                  ▼
              Undo stack
```

When a user performs a new modification after undoing something, the redo history is normally cleared.

Why?

Consider this sequence:

1. Document contains `A`.
2. User changes it to `B`.
3. User changes it to `C`.
4. User undoes to `B`.
5. User makes a different edit, producing `D`.

The old future state `C` no longer represents the branch the user is working on.

Keeping it in redo history could create confusing behaviour.

### A basic history structure

```rust
#[derive(Default)]
struct DocumentHistory {
    undo: Vec<DocumentSnapshot>,
    redo: Vec<DocumentSnapshot>,
}
```

A checkpoint records the current state and invalidates the previous redo branch.

```rust
impl DocumentHistory {
    fn checkpoint(&mut self, document: &Document) {
        self.undo.push(document.snapshot());
        self.redo.clear();
    }
}
```

Undo needs to save the current state into the redo stack before restoring the previous one.

```rust
impl DocumentHistory {
    fn undo(&mut self, document: &mut Document) -> bool {
        let Some(previous) = self.undo.pop() else {
            return false;
        };

        self.redo.push(document.snapshot());
        document.restore(previous);

        true
    }
}
```

Redo performs the opposite operation.

```rust
impl DocumentHistory {
    fn redo(&mut self, document: &mut Document) -> bool {
        let Some(next) = self.redo.pop() else {
            return false;
        };

        self.undo.push(document.snapshot());
        document.restore(next);

        true
    }
}
```

The complete `DocumentHistory` can contain all four methods.

The important principle is that each transition preserves the state needed to reverse itself.

### Example sequence

```rust
fn main() {
    let mut document = Document::new("A");
    let mut history = DocumentHistory::default();

    history.checkpoint(&document);
    document.replace("B");

    history.checkpoint(&document);
    document.replace("C");

    assert_eq!(document.text(), "C");

    history.undo(&mut document);
    assert_eq!(document.text(), "B");

    history.undo(&mut document);
    assert_eq!(document.text(), "A");

    history.redo(&mut document);
    assert_eq!(document.text(), "B");
}
```

The sequence illustrates the history transitions.

It is not yet a complete editor history policy: in particular, the application must decide whether the initial state is recorded automatically and how checkpoints relate to individual edits.

---

## 6. Snapshot size and memory consumption

Full snapshots are conceptually simple.

They can also become expensive.

Suppose a document contains 10 MB of text.

If the application retains 100 independent full snapshots, the text alone could occupy approximately 1 GB, ignoring allocation overhead and other state.

The memory cost can be approximated as:

\[
M \approx N \times S
\]

Where:

- \(M\) is total snapshot memory.
- \(N\) is the number of snapshots.
- \(S\) is the size of one snapshot.

This is a simplified model. Real memory usage depends on allocation strategy, shared data, metadata, and the actual state representation.

The important observation is that snapshot size and history length multiply.

A production editor needs an explicit history policy.

Possible strategies include:

- Limiting the number of snapshots.
- Limiting total retained memory.
- Removing the oldest snapshots.
- Capturing only meaningful state changes.
- Using incremental changes instead of full copies.
- Sharing immutable portions of state.

### 6.1 Bounded snapshot history

A simple history can impose a maximum number of snapshots.

```rust
use std::collections::VecDeque;

struct DocumentHistory {
    snapshots: VecDeque<DocumentSnapshot>,
    capacity: usize,
}
```

The caretaker can evict the oldest snapshot when the capacity is exceeded.

```rust
impl DocumentHistory {
    fn new(capacity: usize) -> Self {
        Self {
            snapshots: VecDeque::new(),
            capacity,
        }
    }

    fn checkpoint(&mut self, document: &Document) {
        if self.capacity == 0 {
            return;
        }

        if self.snapshots.len() == self.capacity {
            self.snapshots.pop_front();
        }

        self.snapshots.push_back(document.snapshot());
    }
}
```

A `VecDeque` is useful because it supports efficient removal from the front and insertion at the back.

The example limits snapshot count, not actual memory consumption.

A single snapshot might be much larger than another.

A more advanced implementation would track estimated or measured retained memory and evict snapshots according to a memory budget.

### 6.2 History policy is a separate responsibility

The originator knows how to capture and restore state.

The caretaker decides how long snapshots remain available.

This distinction allows different history policies to be used with the same originator.

For example:

- A small editor might retain the last 50 snapshots.
- A large editor might retain snapshots within a memory budget.
- A server might retain checkpoints only at transaction boundaries.
- A configuration tool might preserve a limited number of named versions.

The Memento pattern does not dictate a particular retention policy.

---

## 7. Full snapshots versus incremental changes

A full snapshot stores the complete state.

An alternative is to store only what changed.

Imagine a document initially contains:

```text
Hello world
```

The user replaces `world` with `Rust`.

A full snapshot stores the previous complete document.

An incremental representation might store:

```text
Position: 6
Removed: "world"
Inserted: "Rust"
```

The system can reverse this operation by removing the inserted text and restoring the removed text.

This is a different storage strategy.

### Full snapshots

Advantages:

- Simple to capture.
- Straightforward to restore.
- Independent of earlier snapshots.
- Useful for recovery and persistence.
- Less complicated to reason about.

Disadvantages:

- Can consume substantial memory.
- Copying large state can be expensive.
- Repeatedly storing similar states creates duplication.

### Incremental changes

Advantages:

- Can reduce storage substantially.
- Can represent individual editing operations.
- Useful when changes are small relative to the complete state.
- Can support detailed history and auditing.

Disadvantages:

- Restoration may require replaying multiple changes.
- The correctness of each reverse operation matters.
- A corrupted or missing change can affect later restoration.
- More complicated operations require more complicated inverse representations.

### The relationship with Command

The Command pattern from Chapter 21 is relevant here.

A command represents a requested operation.

For example:

```text
ReplaceText(position, old_text, new_text)
```

A command can sometimes provide an inverse operation.

If the original command replaces `world` with `Rust`, its inverse replaces `Rust` with `world`.

This can support undo without storing a full snapshot after every operation.

However, not every operation has a simple inverse.

For example:

- Sending an email.
- Charging a payment.
- Publishing a message.
- Deleting an external resource.

These operations may not be truly reversible.

A command history and a snapshot history solve related but different problems.

A system can also combine them: retain incremental changes for ordinary editing and periodically create full snapshots as recovery checkpoints.

---

## 8. Copy-on-write snapshots and shared state

A full clone does not always need to duplicate every underlying allocation.

Rust provides `Arc` for shared ownership across threads and `Rc` for single-threaded shared ownership.

When the underlying data is immutable, multiple snapshots can share the same allocation.

Consider:

```rust
use std::sync::Arc;

#[derive(Clone)]
struct SharedDocument {
    text: Arc<String>,
}
```

Cloning `SharedDocument` clones the `Arc`, increasing its reference count instead of cloning the entire string.

```rust
fn main() {
    let document = SharedDocument {
        text: Arc::new("large document".to_owned()),
    };

    let snapshot = document.clone();

    assert!(Arc::ptr_eq(&document.text, &snapshot.text));
}
```

Both values refer to the same allocation.

This is cheap compared with cloning the entire string.

But there is an important limitation:

`Arc<T>` provides shared ownership, not permission to mutate the shared value arbitrarily.

If the application wants to modify the text while preserving older snapshots, it needs a copy-on-write strategy.

### Using `Arc::make_mut`

```rust
use std::sync::Arc;

#[derive(Clone)]
struct SharedDocument {
    text: Arc<String>,
}

impl SharedDocument {
    fn replace(&mut self, new_text: String) {
        *Arc::make_mut(&mut self.text) = new_text;
    }
}
```

`Arc::make_mut` provides mutable access.

If the allocation is uniquely owned, it can be modified directly.

If other strong references exist, the underlying value is cloned first so that those other owners continue observing the previous value.

This gives the application a useful property:

- Unchanged state can be shared.
- Mutating one version does not modify the other snapshots.
- Cloning a snapshot can be inexpensive when the data is shared.

### Important limitation

Copy-on-write does not make mutation free.

If many snapshots share a large allocation and a mutation occurs, the system may need to clone the underlying value.

Repeated changes can therefore create substantial copying.

For very large documents, specialized persistent data structures, ropes, piece tables, or other storage models may provide better performance.

The correct choice depends on:

- Document size.
- Mutation frequency.
- Snapshot frequency.
- How much data changes per operation.
- Memory constraints.
- Required restoration speed.

The important architectural principle is that the Memento pattern does not prescribe how state must be stored.

It defines the relationship between state capture, preservation, and restoration.

---

## 9. Persisted snapshots and serialization

So far, snapshots have existed only in memory.

But many applications need to restore state after a process exits.

Examples include:

- Saving an editor's recovery state.
- Persisting a game's progress.
- Saving application checkpoints.
- Restoring a workflow after a server restart.
- Retaining previous configuration versions.

This introduces serialization.

A serialized snapshot represents application state in a format that can be written to storage and reconstructed later.

For example, a conceptual JSON representation might look like:

```json
{
  "version": 1,
  "state": {
    "text": "The saved document",
    "cursor": 12
  }
}
```

This is not the same thing as storing a Rust object directly.

The application must define how its state maps to the serialized representation.

### 9.1 Why schema versions matter

Suppose version 1 of the application stores:

```json
{
  "version": 1,
  "state": {
    "text": "Hello",
    "cursor": 5
  }
}
```

Later, version 2 introduces a document title.

The new representation might look like:

```json
{
  "version": 2,
  "state": {
    "title": "Notes",
    "text": "Hello",
    "cursor": 5
  }
}
```

What happens when version 2 loads a snapshot created by version 1?

The application needs a migration or compatibility policy.

Possible approaches include:

- Supporting old versions directly.
- Migrating old snapshots into the new representation.
- Rejecting unsupported versions with a clear error.
- Providing a default for newly introduced fields where semantically valid.

Never assume that a serialized snapshot will remain compatible forever.

### 9.2 A typed serialized representation

With Serde, an application can define an explicit persistence format.

For example:

```rust
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize)]
struct StoredDocumentSnapshot {
    version: u32,
    text: String,
    cursor: usize,
}
```

The persistence representation is deliberately separate from the internal document type.

That gives the application more freedom to change its internal implementation without necessarily changing its storage format.

A serialization layer can convert between the internal memento and the stored representation.

The exact conversion and migration logic depends on the application's versioning requirements.

### 9.3 Persistence is more than serialization

Writing a snapshot to a file does not automatically make the persistence system reliable.

A robust implementation may need to address:

- Partial writes.
- Interrupted processes.
- Atomic replacement.
- Corrupted data.
- File permissions.
- Encryption where appropriate.
- Storage quotas.
- Version migration.
- Concurrent writers.
- Recovery from failed writes.

For example, writing a new snapshot directly over the only valid recovery file can be dangerous if the process terminates halfway through the operation.

A common strategy is to write a new file or temporary representation and then perform an atomic replacement where the underlying storage supports it.

The Memento pattern provides a state representation. Reliable persistence requires additional storage and recovery design.

---

## 10. Memento does not automatically roll back external effects

This is one of the most important limitations of snapshots.

Imagine a workflow:

1. A user places an order.
2. The application charges a payment.
3. The application sends a confirmation email.
4. The application records the order in a database.

Suppose the application restores an earlier in-memory snapshot after something goes wrong.

What happens to the payment?

What happens to the email?

What happens to the database record?

Restoring the application's memory does not automatically reverse those external effects.

A snapshot records a representation of state.

It does not reverse the outside world.

### A simple example

Imagine a system containing:

```rust
struct Account {
    balance: u64,
}
```

A snapshot might preserve the balance before a withdrawal.

Restoring that snapshot can restore the in-memory balance.

But if the withdrawal was also sent to a banking service, changing the local balance does not reverse the actual transfer.

The local representation and the external operation are different things.

### Transaction rollback

Database transactions provide a different mechanism.

A transaction groups database operations so that the database can commit or roll back changes according to its transactional guarantees.

A transaction is concerned with atomicity and consistency within the database's supported transaction boundary.

A Memento is concerned with preserving and restoring an object's state representation.

They can be used together, but they are not interchangeable.

| Concern | Memento | Database transaction |
|---|---|---|
| Main purpose | Restore captured object state | Commit or roll back database operations |
| State | Application object representation | Transactional database state |
| Lifetime | Depends on snapshot retention | Usually bounded by transaction execution |
| External side effects | Not automatically reversed | Not automatically reversed outside transaction boundary |
| Typical use | Undo, checkpoints, recovery | Atomic data updates |

### Compensation and distributed workflows

For external operations that cannot be rolled back directly, applications may use compensating actions.

For example:

- A payment might be refunded.
- A reservation might be cancelled.
- An order might be marked as cancelled.
- A previously published operation might require a corrective event.

These are not necessarily exact inverses.

A refund does not erase the fact that a payment occurred. It creates another business operation.

In distributed systems, a sequence of operations with compensating actions is often associated with the Saga pattern.

That is a workflow-level concern, not a property provided by Memento.

The distinction matters because an application must never promise that restoring a snapshot reverses an external operation unless it has an explicit mechanism to do so.

---

## 11. Memento and Command: choosing the right history model

Memento and Command are closely related in applications that support undo.

But they preserve different things.

### Command

A command represents an operation.

For example:

```text
InsertText(position, text)
DeleteText(position, length)
MoveCursor(position)
```

A command history records operations that were performed or requested.

An undoable command may contain enough information to reverse its operation.

### Memento

A memento represents a captured state.

For example:

```text
Document state:
    text = "Hello world"
    cursor = 5
```

A history of mementos records states rather than operations.

### Comparison

| Aspect | Command history | Memento history |
|---|---|---|
| Stores | Operations | State snapshots |
| Undo | Executes inverse operation or compensation | Restores an earlier state |
| Storage | Depends on command payload | Depends on snapshot size |
| Replay | Can replay operations | Restores captured states |
| Main complexity | Correct inverse operations | Snapshot size and restoration |
| Best suited to | Operation-oriented workflows | State-oriented restoration |

### Combining both

An editor could use commands for ordinary editing and periodically capture full snapshots.

For example:

```text
Snapshot 0
    │
    ├── InsertText
    ├── DeleteText
    ├── MoveCursor
    ├── InsertText
    │
Snapshot 1
    │
    ├── DeleteText
    ├── InsertText
    │
Snapshot 2
```

To recover a recent state, the application can load the latest snapshot and replay the commands that followed it.

This is useful when replaying every operation from the beginning would be expensive.

The same general idea appears in event-sourced systems, where state can be reconstructed from an event history and snapshots can accelerate recovery.

However, event sourcing is a broader architectural approach with additional requirements around event schemas, ordering, versioning, and consistency. A list of Memento snapshots alone is not event sourcing.

---

## 12. State consistency and snapshot boundaries

A snapshot is only useful if it captures a coherent state.

Consider an object containing:

```rust
struct ShoppingCart {
    items: Vec<CartItem>,
    total: u64,
}
```

Suppose the total is derived from the items.

If the snapshot captures the items before an update but captures the total after the update, the restored state becomes inconsistent.

The application should capture related state together at a well-defined boundary.

There are two possible strategies.

### Store all relevant state

The snapshot includes both the items and total.

Restoration reproduces the exact captured representation.

This can be useful when the total is not cheap to calculate or has independent meaning.

### Store authoritative state and recompute derived values

The snapshot stores only the items.

After restoration, the total is recalculated.

This avoids retaining redundant state and reduces the risk of inconsistent values.

Which approach is appropriate depends on whether the field is authoritative or derived.

### Snapshot boundaries in concurrent systems

The problem becomes more complicated when multiple threads can modify related state.

A snapshot taken while one field is being updated and another is not can capture a state that never existed as a valid logical state.

For concurrent systems, snapshot creation may need:

- A mutex or another synchronization boundary.
- Immutable state versions.
- Version counters.
- Transactional reads.
- A consistent checkpoint protocol.

The important requirement is not merely that the snapshot is a copy.

It must represent a state that the application is allowed to restore.

---

## 13. Common mistakes

### Mistake 1: Exposing snapshot internals

If the caretaker can freely modify every field of a snapshot, it becomes coupled to the originator's representation.

Keep snapshot details private where possible.

The originator should control snapshot creation and restoration.

### Mistake 2: Capturing too little state

If the application restores text but forgets cursor position, selection, or other important state, the restoration may be incomplete.

Define exactly what constitutes a restorable state.

### Mistake 3: Capturing everything indiscriminately

Not every field belongs in a snapshot.

Temporary caches, file handles, thread synchronization primitives, and derived values may not be appropriate to preserve.

Capture the state required for restoration, not every field that happens to exist.

### Mistake 4: Unlimited history

A snapshot history can consume substantial memory.

Set an explicit retention policy.

Consider count limits, memory limits, eviction, and incremental representations.

### Mistake 5: Assuming `Clone` is always cheap

Cloning an `Arc` is generally cheap relative to cloning a large owned structure.

Cloning a `String` duplicates its contents.

The cost depends on the type's `Clone` implementation.

Do not assume every snapshot is inexpensive merely because it uses `.clone()`.

### Mistake 6: Confusing snapshots with transactions

Restoring an in-memory object does not undo a payment, email, network request, or database operation.

External effects need their own transaction, compensation, or recovery mechanisms.

### Mistake 7: Ignoring snapshot versioning

Persisted snapshots may outlive the version of the application that created them.

Define compatibility and migration policies.

### Mistake 8: Capturing inconsistent state

A snapshot must represent a coherent state.

Coordinate capture when multiple related fields or concurrent updates are involved.

---

## 14. When to use Memento

### Use Memento when:

- An application needs undo or redo.
- A component needs recoverable checkpoints.
- The internal state should remain encapsulated.
- A caretaker must retain previous states without understanding their representation.
- An application needs to restore an earlier in-memory configuration.
- Recovery requires capturing a coherent state at defined boundaries.

### Consider alternatives when:

- The state is extremely large and full copies are too expensive.
- Operations have simple, reliable inverse commands.
- A transaction already provides the required rollback semantics.
- The state can be cheaply recomputed.
- A persistent immutable data structure provides better sharing.
- The application needs durable workflow recovery rather than only object-state restoration.

Memento is not a requirement for every undo feature.

For some applications, a command history is simpler.

For others, a full snapshot is the clearest solution.

A hybrid approach is also possible.

The design should follow the nature of the state and the guarantees the application needs.

---

## 15. Exercises

### Exercise 1: Implement undo history in a list

Create a list that supports:

- Adding an item.
- Removing an item.
- Capturing a snapshot.
- Restoring a previous snapshot.

Use a separate memento type.

Ensure that the caretaker does not directly modify the internal list representation.

### Exercise 2: Add snapshot limits and eviction

Extend the history manager with a maximum number of retained snapshots.

When the limit is reached, remove the oldest snapshot.

Then consider a memory-budget-based policy instead of a simple count limit.

Explain why snapshot count alone may not accurately represent memory consumption.

### Exercise 3: Serialize and restore a typed snapshot

Define a typed snapshot representation for a document.

Serialize it to JSON using Serde.

Then deserialize it and restore the document.

Add a version field and explain what should happen when an unsupported version is encountered.

### Exercise 4: Compare full and delta snapshots

Implement two approaches for a small text document:

1. Store a complete copy after each modification.
2. Store the change required to reverse each modification.

Compare:

- Memory consumption.
- Restoration complexity.
- Implementation complexity.
- Behaviour when a change is missing or corrupted.

Explain which design you would choose for a small editor and why.

### Exercise 5: Explain why undo cannot restore a sent email

Design an application that captures a snapshot before sending an email.

After the email is sent, restore the snapshot.

Explain why the email remains sent.

Then describe how a compensating operation or another workflow design might address the business requirement.

### Exercise 6: Add redo support

Extend the document history with undo and redo stacks.

Ensure that:

- Undo preserves the current state for redo.
- Redo preserves the current state for undo.
- A new modification clears the redo history.
- Empty histories return a meaningful result.

Test several sequences of modifications, undo operations, and redo operations.

### Exercise 7: Choose what belongs in a snapshot

Imagine a document object containing:

- Text.
- Cursor position.
- Selection.
- Cached syntax highlighting.
- Open file handle.
- Current theme.
- Undo history.

Decide which fields should be captured and which should be reconstructed or managed separately.

Justify each decision.

### Exercise 8: Snapshot consistency

Design a shopping cart with items and a derived total.

Create a snapshot strategy that prevents the restored cart from containing an inconsistent combination of items and total.

Compare storing the total with recalculating it.

---

## Chapter summary

The Memento pattern captures an object's state so that it can be restored later without exposing the object's internal representation to the component retaining that state.

It has three main participants:

- The **originator** owns the real state and knows how to capture and restore it.
- The **memento** represents a captured state.
- The **caretaker** retains snapshots and decides when to request restoration.

Rust can implement Memento using ordinary structs, private fields, ownership, and cloning. More advanced implementations can use `Arc`, copy-on-write, persistent data structures, serialization, and bounded history.

The pattern does not prescribe a storage strategy. Full snapshots are simple but can be expensive. Incremental changes reduce duplication but increase restoration complexity. Copy-on-write can share unchanged data but does not eliminate the cost of mutation.

Most importantly, restoring a snapshot is not equivalent to reversing external effects. Database transactions, compensating operations, and distributed workflow recovery solve different problems.

**The central principle is that an object should control how its state is captured and restored, while another component can retain those captured states without needing to understand their internal representation.**

---

## Further reading

- *Design Patterns: Elements of Reusable Object-Oriented Software* — Memento, Gang of Four.
- [The Rust Book: Ownership and the Clone Trait](https://doc.rust-lang.org/book/ch04-01-what-is-ownership.html)
- [Rust Standard Library: `std::sync::Arc`](https://doc.rust-lang.org/std/sync/struct.Arc.html)
- [Rust Standard Library: `std::collections::VecDeque`](https://doc.rust-lang.org/std/collections/struct.VecDeque.html)
- [Serde Documentation](https://serde.rs/)
- [Rust Standard Library: `Arc::make_mut`](https://doc.rust-lang.org/std/sync/struct.Arc.html#method.make_mut)