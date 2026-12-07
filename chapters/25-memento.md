# Chapter 25

# Memento: Capturing State as a Recoverable Snapshot

## Learning objectives
- capture state without exposing an implementation;
- define snapshot, originator, and caretakers;
- copy, serialize, or cheaply share state;
- preserve private invariants;
- distinguish snapshotting from transaction rollback.

## The editor that needs undo

A text editor must restore a previous document state. A public mutable snapshot could break invariants or couple undo to document fields.

```rust
#[derive(Clone, Debug)]
struct DocumentSnapshot { text: String, cursor: usize }

#[derive(Debug)]
struct Document { text: String, cursor: usize }

impl Document {
    fn snapshot(&self) -> DocumentSnapshot {
        DocumentSnapshot { text: self.text.clone(), cursor: self.cursor }
    }

    fn restore(&mut self, snapshot: DocumentSnapshot) {
        self.text = snapshot.text;
        self.cursor = snapshot.cursor;
    }

    fn replace(&mut self, text: impl Into<String>) { self.text = text.into(); self.cursor = self.text.len(); }
}

fn main() {
    let mut document = Document { text: "one".to_owned(), cursor: 3 };
    let snapshot = document.snapshot();
    document.replace("two");
    document.restore(snapshot);
    assert_eq!(document.text, "one");
}
```

The snapshot is a private-facing value. The caretaker may store it without understanding fields.

## Serialization snapshots

A persisted snapshot can use `serde` and a schema version:

```rust
// Conceptual stable JSON representation:
// { "version": 1, "state": { "text": "...", "cursor": 3 } }
```

Snapshots require explicit migration and storage limits.

## Copy-on-write snapshots

Immutable structures can use `Arc` or persistent data structures to share unchanged state. Copy-on-write reduces memory but complicates mutation and lifetime.

## Trade-offs

- Full snapshots are simple and can grow quickly.
- Incremental changes reduce storage.
- Snapshots preserve data but not external side effects.
- Transactions and undo have different durability models.

## Exercises
1. Implement undo history in a list.
2. Add snapshot limits and eviction.
3. Serialize and restore a typed snapshot.
4. Compare full and delta snapshots.
5. Explain why undo cannot restore a sent email.

## Chapter summary

Memento captures recoverable state while hiding it from the caretaker. Rust `Clone`, private snapshot types, serialization, and copy-on-write can implement it. A snapshot records state, not every external effect.
