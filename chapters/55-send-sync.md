# Chapter 55

# Send, Sync, and Concurrency-Aware Components

## Learning objectives
- explain `Send` and `Sync`;
- identify thread-safe component boundaries;
- use immutable sharing and synchronization;
- understand when an interior type is not thread-safe;
- design actor and shared-resource components.

## Sending a state across threads

```rust
use std::thread;

fn main() {
    let value = String::from("owned");
    let handle = thread::spawn(move || println!("{value}"));
    handle.join().unwrap();
}
```

`String` can move to another thread because it implements `Send`.

## Shared references

A type is `Sync` when references `&T` can be shared safely. `Mutex<T>` implements synchronization around `T`.

```rust
use std::sync::{Arc, Mutex};
fn main() {
    let state = Arc::new(Mutex::new(0u64));
    let children: Vec<_> = (0..4).map(|_| { let state = state.clone(); std::thread::spawn(move || *state.lock().unwrap() += 1) }).collect();
    for child in children { child.join().unwrap(); }
}
```

## Component contracts

Thread-safe traits may add `Send + Sync` bounds:

```rust
trait Handler: Send + Sync { fn handle(&self); }
```

This prevents an actor or runtime from accepting a non-thread-safe implementation.

## Exercises
1. Add `Send + Sync` to a service trait.
2. Find a `Rc` that cannot cross threads.
3. Replace a thread-shared map with `Arc<RwLock<_>>`.
4. Explain poison and panic behavior.
5. Document which component owns mutable state.

## Chapter summary

`Send` permits ownership transfer to threads. `Sync` permits shared references across threads. Rust type traits make concurrency contracts visible and reject unsafe component graphs at compile time.
