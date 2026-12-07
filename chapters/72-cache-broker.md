# Chapter 72

# Case Study: Cache and Message Broker

## Learning objectives
- design cache eviction and expiration;
- protect cache state across threads;
- implement bounded broker queues;
- distinguish cache miss, stale value, and broker delivery;
- test concurrency and lifecycle.

## Cache

```rust
use std::collections::HashMap;
use std::sync::Mutex;

struct Cache { values: Mutex<HashMap<String, String>> }
impl Cache {
    fn get(&self, key: &str) -> Option<String> { self.values.lock().unwrap().get(key).cloned() }
    fn insert(&self, key: String, value: String) { self.values.lock().unwrap().insert(key, value); }
}
```

## Broker

A broker owns bounded topics and subscribers. Messages can be delivered in memory or durable, but the API must distinguish those guarantees.

```rust
use std::sync::mpsc;
fn broker() -> (mpsc::SyncSender<u64>, mpsc::Receiver<u64>) { mpsc::sync_channel(128) }
```

## Tests

Test eviction, expiry, concurrent get/insert, queue saturation, duplicate subscribe, and shutdown.

## Summary

The cache combines Proxy and synchronization. The broker combines message passing, actors, bounded communication, and lifecycle management. Treat them as separate resources with explicit guarantees.
