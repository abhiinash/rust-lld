# Chapter 56

# Atomic Operations and Synchronization Trade-offs

## Learning objectives
- use atomics for counters and flags;
- explain ordering levels conceptually;
- choose locks, atomics, and channels;
- avoid memory-ordering mistakes;
- identify throughput and cache concerns.

## Counter and stop flag

```rust
use std::sync::atomic::{AtomicBool, Ordering};

fn main() {
    let stop = AtomicBool::new(false);
    stop.store(true, Ordering::Release);
    assert!(stop.load(Ordering::Acquire));
}
```

For simple counters, `Relaxed` is sufficient if no happens-before relationship depends on the value.

## Trading correctness and complexity

- `Mutex` protects compound invariants.
- Atomics protect one atomic operation.
- Channels serialize state behind ownership.
- `RwLock` optimizes readers if contention is measurable.

## Memory ordering warning

Use `SeqCst` until a clear ordering analysis exists. `Acquire/Release` is for synchronization of associated state. `Relaxed` does not provide that relationship.

## Exercises
1. Implement an atomic request counter.
2. Add an atomic stop flag.
3. Explain why increment and state update need a lock.
4. Compare channel and atomic stop mechanisms.
5. Review every atomic ordering choice.

## Chapter summary

Atomics are low-level synchronization tools for individual values and flags. Locks and channels are easier to reason about for compound invariants. Start with a clear consistency requirement, then choose the primitive.
