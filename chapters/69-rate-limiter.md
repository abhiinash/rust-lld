# Chapter 69

# Case Study: Rate Limiter

## Learning objectives
- define rate-limit policies;
- implement strategy and proxy boundaries;
- synchronize counters and time;
- apply backpressure or rejection;
- test window and concurrency behavior.

## Policy

```rust
#[derive(Clone)]
struct FixedWindow { limit: u32, used: u32 }

trait RatePolicy { fn allow(&mut self) -> bool; }
impl RatePolicy for FixedWindow { fn allow(&mut self) -> bool { if self.used < self.limit { self.used += 1; true } else { false } } }
```

A real implementation adds time-window reset under a clock and synchronization primitive.

## Architecture

A proxy checks quota before forwarding a request. Different clients use keyed state. Distributed limiters need a shared store and atomic increment semantics.

## Tests

Test limit, window reset, tenant isolation, clock change, concurrency, and distributed duplicate requests.

## Summary

The project combines Proxy, Strategy, concurrency, atomics or locks, and configuration. It should not claim distributed exactness without durable coordination.
