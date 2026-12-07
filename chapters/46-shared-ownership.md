# Chapter 46

# Shared Ownership and Interior Mutability

## Learning objectives
- choose `Rc`, `Arc`, `RefCell`, and `Mutex` by thread and mutation needs;
- distinguish shared ownership from shared mutation;
- identify runtime borrow and lock failures;
- design cooperative mutable components;
- avoid double-lock and reentrancy surprises.

## A document graph with shared leaves

```rust
use std::rc::Rc;
use std::cell::RefCell;

#[derive(Default)]
struct Node { value: i32, children: Vec<Rc<RefCell<Node>>> }

fn main() {
    let leaf = Rc::new(RefCell::new(Node { value: 3, ..Default::default() }));
    leaf.borrow_mut().value += 1;
    assert_eq!(leaf.borrow().value, 4);
}
```

`Rc` permits multiple owners in one thread. `RefCell` permits mutation after shared ownership, but borrow rules move from compile time to runtime.

## Threaded ownership

Use `Arc<Mutex<T>>` for shared mutable state across threads:

```rust
use std::sync::{Arc, Mutex};

fn main() {
    let state = Arc::new(Mutex::new(0));
    let child = { let state = state.clone(); std::thread::spawn(move || *state.lock().unwrap() += 1) };
    child.join().unwrap();
    assert_eq!(*state.lock().unwrap(), 1);
}
```

Use `RwLock` when reads dominate and locking overhead is justified.

## Interior mutability trade-offs

- `RefCell` is single-threaded and borrow-checked at runtime.
- `Mutex` blocks and poisons on panics.
- `RwLock` allows readers but writes wait.
- `Arc<Atomic*>` is limited to atomic value operations.

## Exercises
1. Replace `Rc<RefCell<T>>` with `Arc<Mutex<T>>` for a threaded example.
2. Add reentrant locking and explain deadlock risk.
3. Compare `RwLock` and `Mutex` for read-heavy data.
4. Use `Weak` to remove a cycle.
5. Replace interior mutability with an owned update API.

## Chapter summary

Shared ownership answers who keeps a value alive; interior mutability answers who may mutate it. Select thread and borrow constraints first, then synchronization primitives.
