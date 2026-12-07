# Chapter 49

# The Type-State Pattern

## Learning objectives
- encode lifecycle states in types;
- prevent invalid method calls at compile time;
- consume values during state transitions;
- compare runtime and compile-time state;
- manage public API verbosity.

## The connection that cannot be used unopened

```rust
use std::marker::PhantomData;

struct Closed; struct Open;
struct Connection<S> { state: PhantomData<S> }

impl Connection<Closed> {
    fn open(self) -> Connection<Open> { Connection { state: PhantomData } }
}

impl Connection<Open> {
    fn send(&self, payload: &str) { println!("{payload}"); }
}

fn main() {
    let connection = Connection::<Closed> { state: PhantomData };
    let connection = connection.open();
    connection.send("hello");
}
```

A `Closed` connection has no `send` method. Runtime protocol errors become type errors.

## External state

Configurations loaded from disk may contain unknown states. Type-state is useful after parsing, not before:

```rust
fn parse_state(raw: &str) -> Option<bool> { match raw { "open" => Some(true), _ => None } }
```

## Trade-offs

- Prevents invalid call sequences.
- Increases generic types and conversion code.
- Not suitable for highly dynamic state graphs.
- Public APIs may expose state types.

## Exercises
1. Add closed, open, and authenticated states.
2. Prevent sending without authentication.
3. Add a shutdown transition.
4. Compare runtime state and type-state.
5. Test impossible calls conceptually in a compile-fail test.

## Chapter summary

Type-state encodes lifecycle phases in Rust types. It is strongest for known protocols and should be applied after external data is parsed. Runtime state remains appropriate for serialized, dynamic, or operational state.
