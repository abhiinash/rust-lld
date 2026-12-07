# Chapter 27

# State: Letting Valid Transitions Govern Behavior

## Learning objectives
- model states and transitions explicitly;
- separate runtime state machines from compile-time type-state;
- prevent invalid operations;
- implement state transitions with enums or state objects;
- test transition tables and terminal states.

## The document workflow

A document is draft, review, published, or archived. Publishing a draft sends it to review, while withdrawing a published document is allowed only by an explicit transition.

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
enum DocumentState { Draft, Review, Published, Archived }

#[derive(Debug, Clone, PartialEq, Eq)]
struct Document { state: DocumentState }

impl Document {
    fn submit(&mut self) -> Result<(), &'static str> {
        match self.state {
            DocumentState::Draft => { self.state = DocumentState::Review; Ok(()) }
            _ => Err("only drafts can be submitted"),
        }
    }

    fn publish(&mut self) -> Result<(), &'static str> {
        match self.state {
            DocumentState::Review => { self.state = DocumentState::Published; Ok(()) }
            _ => Err("only review documents can be published"),
        }
    }
}

fn main() {
    let mut document = Document { state: DocumentState::Draft }; document.submit().unwrap(); document.publish().unwrap();
    assert_eq!(document.state, DocumentState::Published);
}
```

Enum state is compact and exhaustive. It is appropriate for runtime state with serialized forms or external events.

## State objects

Trait-backed states may own behavior and resources:

```rust
trait ConnectionState { fn send(&mut self, payload: &[u8]) -> Result<(), &'static str>; }

struct Closed;
impl ConnectionState for Closed { fn send(&mut self, _: &[u8]) -> Result<(), &'static str> { Err("closed") } }
```

This style adds indirection but permits state-specific implementations.

## Runtime state versus type-state

Runtime state answers whether an operation is valid now. Type-state makes operation availability part of the type:

```rust
struct Draft; struct Published;
struct TypedDocument<S> { text: String, state: std::marker::PhantomData<S> }

impl TypedDocument<Draft> {
    fn publish(self) -> TypedDocument<Published> { TypedDocument { text: self.text, state: std::marker::PhantomData } }
}
```

Type-state prevents calling `publish` in the wrong state at compile time. It is not always appropriate for external state loaded at runtime.

## Trade-offs

- Enums prevent an unhandled state only if all matches are exhaustive.
- State objects separate behavior but complicate ownership.
- Type-state adds generics and conversion methods.
- Runtime state machines use an explicit transition table and result.

## Exercises
1. Add archive and withdraw transitions.
2. Build a vending state machine.
3. Implement an exhaustive transition table.
4. Compare enum and type-state models.
5. Test every illegal transition.

## Chapter summary

State makes transitions explicit and keeps state-specific rules understandable. Rust enums are often the simplest implementation. State objects and type-state types add capability or behavior guarantees when their extra complexity is worthwhile.
