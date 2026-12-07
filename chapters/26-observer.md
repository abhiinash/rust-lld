# Chapter 26

# Observer: Distributing Change Without Tight Coordination

## Learning objectives
- notify interested components without peer references;
- distinguish observers, events, callbacks, and channels;
- handle ownership and mutable subscribers;
- define delivery guarantees;
- avoid event systems for simple return values.

## The inventory change with many reactions

Changing stock should update caches, notify a dashboard, and schedule replenishment. A stock service should not own all those responsibilities.

```rust
#[derive(Clone, Debug)]
struct StockChanged { sku: String, quantity: u32 }

trait StockObserver: Send + Sync { fn on_stock_changed(&self, event: &StockChanged); }

#[derive(Default)]
struct Inventory { observers: std::sync::RwLock<Vec<std::sync::Arc<dyn StockObserver>>> }

impl Inventory {
    fn subscribe(&self, observer: std::sync::Arc<dyn StockObserver>) { self.observers.write().unwrap().push(observer); }
    fn change_stock(&self, sku: &str, quantity: u32) {
        let event = StockChanged { sku: sku.to_owned(), quantity };
        for observer in self.observers.read().unwrap().iter() { observer.on_stock_changed(&event); }
    }
}

fn main() { let inventory = Inventory::default(); inventory.change_stock("A-1", 4); }
```

Notification is synchronous and in-process. It does not provide retries or persistence.

## Closures

```rust
struct Signal<F> { subscribers: std::sync::Mutex<Vec<F>> }

impl<F: Fn(u32)> Signal<F> {
    fn notify(&self, value: u32) { for subscriber in self.subscribers.lock().unwrap().iter() { subscriber(value); } }
}

fn main() {
    let signal = Signal { subscribers: std::sync::Mutex::new(vec![|value| println!("stock {value}")]) };
    signal.notify(3);
}
```

Closures are concise but require lifetime and thread-safety decisions for shared observers.

## Event delivery guarantees

A useful observer API states whether notifications are:
- synchronous or queued;
- best-effort or retryable;
- delivered at least once or at most once;
- ordered;
- durable across process restart.

## Common mistakes

- Invoking observers that mutate the originator under a read lock.
- Forgetting observer removal and lifetime.
- Using a global event bus to hide dependencies.
- Treating an in-memory notification as durable integration.

## Exercises
1. Implement unsubscribe safely.
2. Add typed stock events.
3. Compare observers and bounded channels.
4. Prevent reentrant mutation.
5. Document delivery guarantees.

## Chapter summary

Observer distributes change through subscribers. Rust uses traits, closures, `Arc`, synchronization, or channels. Choose the mechanism based on ownership and delivery guarantees, not naming convenience.
