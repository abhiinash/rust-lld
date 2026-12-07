# Chapter 59

# Backpressure and Bounded Communication

## Learning objectives
- explain bounded queues and producer pressure;
- choose blocking, dropping, and rejecting behavior;
- use bounded channels and semaphores;
- measure queue depth and worker capacity;
- avoid unbounded retry loops.

## The producer that outruns the consumer

An ingestion loop receives events faster than workers process them. An unbounded channel hides memory growth until the process crashes.

```rust
use std::sync::mpsc;

fn main() {
    let (sender, receiver) = mpsc::sync_channel::<u64>(32);
    std::thread::spawn(move || for value in receiver { println!("{value}"); });
    sender.send(1).unwrap();
}
```

The channel is bounded by one sender waiting when capacity is full.

## Policy

- Block: applies producer pressure.
- Reject: fast but loses or returns work.
- Drop: suitable only for explicitly lossy data.
- Buffer by priority: can still require a bound.
- Retry: needs delay and a total budget.

## Exercises
1. Add timeout behavior to send.
2. Reject with a backpressure error at capacity.
3. Add queue depth metrics.
4. Compare bounded channel and semaphore.
5. Test producer slowdown.

## Chapter summary

Backpressure requires a producer-consumer policy. Bounded channels expose queue pressure and prevent unbounded memory growth. Choose block, reject, drop, or retry based on domain semantics.
