# Chapter 33

# Message Passing and Actor-Based Design

## Learning objectives
- use message ownership instead of shared mutable objects;
- define actor command and response messages;
- use bounded channels and supervision;
- reason about backpressure and failures;
- distinguish actor pattern from a thread pool.

## The counter that can be a message owner

A counter can be changed by an actor thread. Messages request mutation or state.

```rust
use std::sync::mpsc;

#[derive(Debug)]
enum CounterMessage { Increment, Value(mpsc::Sender<u64>) }

fn spawn_counter() -> mpsc::Sender<CounterMessage> {
    let (sender, receiver) = mpsc::channel::<CounterMessage>();
    std::thread::spawn(move || {
        let mut value = 0u64;
        for message in receiver {
            match message {
                CounterMessage::Increment => value += 1,
                CounterMessage::Value(response) => { let _ = response.send(value); }
            }
        }
    });
    sender
}

fn main() {
    let actor = spawn_counter();
    actor.send(CounterMessage::Increment).unwrap();
    let (sender, receiver) = mpsc::channel();
    actor.send(CounterMessage::Value(sender)).unwrap();
    println!("{}", receiver.recv().unwrap());
}
```

The actor owns mutable state and accepts no direct references to it.

## Actor invariants

Only the actor mutates state. A response is a separate message. Panics, channel closure, mailbox growth, and restart behavior are all lifecycle decisions.

## Supervision

A supervisor decides whether to restart a child, restart state, escalate, or stop. Restart without durable state can lose progress. A bounded channel may require the sender to block or reject work.

## Exercises
1. Add decrement and overflow handling.
2. Implement actor shutdown.
3. Replace an unbounded queue with a bounded channel.
4. Define restart state recovery.
5. Compare a mutex and actor for one counter.

## Chapter summary

Actor design centralizes mutable state behind a message protocol. Rust channels and threads provide the mechanism; supervisors and mailbox policies supply lifecycle semantics. Actors are useful when ownership and serialization are clearer than shared locks.
