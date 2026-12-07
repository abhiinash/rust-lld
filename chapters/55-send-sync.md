# Chapter 55

# Send, Sync, and Concurrency-Aware Components

## Learning objectives

By the end of this chapter, you should be able to:

- explain what `Send` and `Sync` guarantee;
- distinguish transferring ownership between threads from sharing references between threads;
- identify thread-safe component boundaries;
- use immutable sharing and synchronization deliberately;
- understand why types such as `Rc<T>` and `RefCell<T>` cannot always cross thread boundaries;
- choose between shared-state and message-passing designs;
- design actor and shared-resource components with explicit concurrency contracts.

## 1. Why concurrency changes component design

A component that works correctly in a single thread is not automatically safe to use from multiple threads.

Consider a service that maintains an internal request counter. In a single-threaded application, several parts of the program might access that counter sequentially. In a multi-threaded application, two threads could attempt to update it simultaneously.

The problem is not simply that two functions are executing at the same time. The problem is that their operations may overlap in ways that violate the component's invariants.

For example, imagine two threads both reading a counter containing `10`, independently calculating `11`, and writing the result. The final value becomes `11`, even though two increments occurred.

This is a race involving shared mutable state.

Rust addresses these problems through ownership, borrowing, synchronization primitives, and two important marker traits:

- `Send`
- `Sync`

These traits describe whether a type can safely participate in cross-thread ownership transfer or shared access.

They are not merely performance annotations. They influence which components can communicate, which resources can be shared, and where synchronization must exist in an architecture.

## 2. The `Send` trait: transferring ownership between threads

A type is `Send` when ownership of its values can safely be transferred between threads.

Consider a simple example:

```rust
use std::thread;

fn main() {
    let value = String::from("owned");

    let handle = thread::spawn(move || {
        println!("{value}");
    });

    handle.join().unwrap();
}
```

The `move` keyword transfers ownership of `value` into the closure. The spawned thread receives ownership and can use the string independently.

`String` implements `Send`, so this transfer is permitted.

The important idea is that the original thread no longer owns the value. There is no simultaneous mutable access to the same `String` through the original owner and the new thread.

### 2.1 What `Send` does not mean

`Send` does not mean that a value can be accessed simultaneously from multiple threads.

It means that ownership can be transferred safely.

For example, a value can be moved from one thread to another without being shared between them. This is often a useful design because it avoids shared mutable state entirely.

A component that receives ownership of a resource can become responsible for its entire lifecycle:

- creating or receiving the resource;
- modifying it;
- maintaining its invariants;
- releasing it when finished.

This is one reason message passing and ownership transfer are common in Rust concurrency designs.

### 2.2 The `Rc<T>` example

Not every type implements `Send`.

Consider `Rc<T>`:

```rust
use std::rc::Rc;

fn main() {
    let shared = Rc::new(String::from("local"));

    // This cannot be used with thread::spawn:
    // the captured Rc<String> is not Send.
    //
    // std::thread::spawn(move || {
    //     println!("{shared}");
    // });
}
```

`Rc<T>` uses a non-atomic reference count. Its reference-count updates are not designed for concurrent access from multiple threads.

Allowing an `Rc<T>` to move freely between threads could therefore introduce data races in its reference-count management.

For single-threaded shared ownership, `Rc<T>` is useful. For cross-thread shared ownership, Rust provides `Arc<T>`, which uses atomic reference counting.

The distinction is not that `Rc<T>` is inherently bad. It is that its ownership mechanism is designed for a different execution model.

## 3. The `Sync` trait: sharing references between threads

`Sync` describes shared access rather than ownership transfer.

A type `T` is `Sync` if and only if `&T` is `Send`.

In practical terms, a type is `Sync` when shared references to its values can safely be used across thread boundaries.

Consider an immutable value:

```rust
use std::sync::Arc;
use std::thread;

fn main() {
    let message = Arc::new(String::from("shared message"));

    let mut handles = Vec::new();

    for _ in 0..3 {
        let message = Arc::clone(&message);

        let handle = thread::spawn(move || {
            println!("{message}");
        });

        handles.push(handle);
    }

    for handle in handles {
        handle.join().unwrap();
    }
}
```

Each thread receives an `Arc` handle pointing to the same allocation. The string is read through shared references.

This is safe because `String` supports shared immutable access across threads, and `Arc` manages its reference count atomically.

### 3.1 `Send` and `Sync` are different guarantees

It is important not to treat these traits as synonyms.

| Trait | Guarantee | Architectural question |
|---|---|---|
| `Send` | Ownership can move between threads safely | Can this component transfer the value to another thread? |
| `Sync` | Shared references can be used across threads safely | Can multiple threads share access to this value? |

A type may be `Send` without being `Sync`, or implement both. The traits represent different properties.

For example, `Cell<T>` can be `Send` when its contained type is `Send`, but it is not `Sync`. Its interior mutation mechanism is not designed for simultaneous access through shared references from multiple threads.

This distinction becomes important when designing APIs. A component that only transfers ownership to a worker may require `Send`, while a component shared through `Arc<T>` generally needs stronger guarantees.

## 4. How Rust determines thread-safety

`Send` and `Sync` are unsafe auto traits.

They are called *auto traits* because the compiler can automatically implement them for a type when its fields satisfy the required conditions.

For example:

```rust
struct Configuration {
    retries: u32,
    endpoint: String,
}
```

Both fields support the relevant cross-thread guarantees. Consequently, `Configuration` can also implement `Send` and `Sync`.

However, consider a type containing an `Rc<T>`:

```rust
use std::rc::Rc;

struct LocalCache {
    entries: Rc<String>,
}
```

Because `Rc<String>` is not `Send` or `Sync`, the containing type does not automatically acquire those guarantees.

This is a structural property of the type.

A single field that cannot safely cross a thread boundary can prevent the entire enclosing component from doing so.

That is why concurrency requirements should be considered when choosing the internal representation of a component, not only when spawning threads.

### 4.1 Interior mutability and thread-safety

Rust provides several interior-mutability types, but they do not all have the same concurrency properties.

| Type | Purpose | Cross-thread considerations |
|---|---|---|
| `Cell<T>` | Simple interior mutation | Not `Sync` |
| `RefCell<T>` | Runtime-checked borrowing | Not `Sync` |
| `Mutex<T>` | Synchronized mutable access | Can be shared when `T: Send` |
| `RwLock<T>` | Synchronized reader/writer access | Can be shared when `T: Send + Sync` |

`Cell<T>` and `RefCell<T>` are useful in single-threaded designs. They do not provide synchronization for concurrent access.

A `Mutex<T>` provides exclusive access to its protected value through a lock. An `RwLock<T>` permits multiple readers or one writer at a time.

These primitives make it possible to share state without exposing unsynchronized concurrent mutation.

Chapter 46 introduced shared ownership and interior mutability. The important distinction here is that cross-thread sharing adds requirements that single-threaded shared ownership does not have.

## 5. Shared ownership with `Arc<T>`

`Arc<T>` provides atomically reference-counted shared ownership.

It is the multi-threaded counterpart to `Rc<T>` in situations where multiple owners need to share an allocation.

```rust
use std::sync::Arc;
use std::thread;

fn main() {
    let shared = Arc::new(String::from("shared resource"));

    let first = Arc::clone(&shared);
    let second = Arc::clone(&shared);

    let a = thread::spawn(move || {
        println!("First thread: {first}");
    });

    let b = thread::spawn(move || {
        println!("Second thread: {second}");
    });

    a.join().unwrap();
    b.join().unwrap();
}
```

Cloning an `Arc<T>` clones the ownership handle, not the underlying value.

Both handles refer to the same allocation. The allocation is released when the final strong `Arc` owner is dropped.

### 5.1 `Arc<T>` does not make every type thread-safe

This is a critical distinction.

`Arc<T>` makes reference counting thread-safe. It does not automatically make the contained value safe for concurrent access.

For example:

```rust
use std::cell::RefCell;
use std::sync::Arc;

fn main() {
    let shared = Arc::new(RefCell::new(0));
    
    // Arc<RefCell<i32>> cannot be shared between threads
    // because RefCell<T> is not Sync.
}
```

The atomic reference count does not protect the internal borrowing state of `RefCell<T>`.

A common alternative is `Arc<Mutex<T>>`, which combines shared ownership with synchronized mutable access.

## 6. Protecting shared state with `Mutex<T>`

A mutex provides mutual exclusion.

Only one thread can hold its lock at a time. Other threads attempting to acquire the same lock must wait until the current guard is released.

Consider a shared counter:

```rust
use std::sync::{Arc, Mutex};
use std::thread;

fn main() {
    let state = Arc::new(Mutex::new(0u64));

    let children: Vec<_> = (0..4)
        .map(|_| {
            let state = Arc::clone(&state);

            thread::spawn(move || {
                let mut count = state.lock().unwrap();
                *count += 1;
            })
        })
        .collect();

    for child in children {
        child.join().unwrap();
    }

    println!("Final count: {}", *state.lock().unwrap());
}
```

Each thread receives a cloned `Arc` handle. The mutex protects the counter.

The call to `lock()` returns a guard. Holding that guard means the current thread owns the lock. When the guard is dropped, the lock is released.

The example uses `unwrap()` to keep the demonstration focused. Production code should decide how to handle lock acquisition failures rather than assuming they cannot occur.

### 6.1 Why `Mutex<T>` can make shared mutation safe

A mutex establishes a controlled access boundary.

Instead of allowing every thread to modify the value independently, it requires each thread to acquire the lock before accessing the protected data.

This prevents simultaneous access that could violate memory-safety guarantees.

The type also affects the thread-safety requirements of the protected value. A `Mutex<T>` can be shared across threads when `T: Send`, because access to the value is mediated by the lock.

This is why `Arc<Mutex<T>>` is a common combination for shared mutable state.

The two types have separate responsibilities:

- `Arc<T>` manages shared ownership.
- `Mutex<T>` controls access to mutable state.

Neither replaces the other.

### 6.2 Mutex poisoning

A mutex can become *poisoned* if a thread panics while holding its lock.

Poisoning indicates that the protected state may have been left inconsistent. For example, a thread might have updated one field of a multi-field structure and panicked before updating the other.

Subsequent calls to `lock()` return a `LockResult`, which can contain a `PoisonError`.

The default `unwrap()` behavior causes the current operation to panic when the lock is poisoned.

An application can instead inspect the error and decide whether recovery is safe. The poisoned guard can be recovered through the error's `into_inner()` method, but doing so does not automatically repair the data.

Poisoning is a warning about application-level invariants, not proof that the protected memory is corrupted.

A robust component should decide what its recovery policy is:

- terminate the operation;
- propagate an error;
- inspect and repair the state;
- recover the guard only when continuing is known to be safe.

## 7. Using `RwLock<T>` for reader-heavy workloads

A read-write lock provides two kinds of access:

- Multiple readers can hold read locks simultaneously.
- Only one writer can hold a write lock, and it excludes readers.

For example:

```rust
use std::collections::HashMap;
use std::sync::{Arc, RwLock};
use std::thread;

fn main() {
    let users = Arc::new(RwLock::new(HashMap::new()));

    {
        let mut data = users.write().unwrap();
        data.insert(1, String::from("Alice"));
    }

    let shared = Arc::clone(&users);

    let reader = thread::spawn(move || {
        let data = shared.read().unwrap();

        if let Some(name) = data.get(&1) {
            println!("{name}");
        }
    });

    reader.join().unwrap();
}
```

The write lock is used when modifying the map. The read lock permits access without granting mutable access.

An `RwLock<T>` can be useful when reads substantially outnumber writes. However, it is not automatically faster than a mutex.

Its performance depends on factors such as:

- read-to-write ratio;
- lock contention;
- critical-section duration;
- operating-system and implementation behavior;
- the cost of coordinating readers and writers.

Start with the simplest primitive that preserves correctness. Measure contention before introducing more complicated synchronization.

## 8. Thread lifetimes and scoped threads

The `std::thread::spawn` function requires its closure and captured values to satisfy a `'static` lifetime bound.

This does not mean every captured allocation must literally live forever.

It means the spawned thread cannot rely on a borrowed value whose lifetime may end while that thread is still running.

Consider the earlier `String` example. The `move` closure takes ownership of the string, so the thread does not depend on a borrow from the original stack frame.

Sometimes, however, transferring ownership is unnecessary. A thread may only need to borrow data temporarily.

Rust provides scoped threads for this situation:

```rust
use std::thread;

fn main() {
    let numbers = vec![10, 20, 30];

    thread::scope(|scope| {
        scope.spawn(|| {
            println!("First value: {}", numbers[0]);
        });

        scope.spawn(|| {
            println!("Number of values: {}", numbers.len());
        });
    });
}
```

The scope guarantees that its spawned threads have finished before the scope exits. Therefore, those threads can borrow `numbers` without requiring the borrow to be `'static`.

The usual cross-thread safety requirements still apply: data transferred or shared between threads must satisfy the relevant `Send` and `Sync` constraints.

Scoped threads are useful when work can safely operate on borrowed data and the parent operation can wait for all child threads to finish.

## 9. Designing concurrency-aware component contracts

Concurrency requirements should be visible at architectural boundaries.

Consider a service interface:

```rust
trait Handler: Send + Sync {
    fn handle(&self);
}
```

The `Send + Sync` bounds communicate that implementations of this trait must support ownership transfer and shared-reference access across threads.

This can be appropriate for a service registered in a multi-threaded runtime, where multiple worker threads may hold references to the same handler.

However, these bounds do not automatically make every implementation logically correct under concurrent use.

For example, if `handle(&self)` modifies internal state, that mutation must use a suitable synchronization mechanism. The trait bounds guarantee memory-safety properties; they do not guarantee that the component's business rules are correct under every possible interleaving.

A trait object can express the same contract:

```rust
Box<dyn Handler + Send + Sync>
```

Or, when shared ownership is required:

```rust
use std::sync::Arc;

Arc<dyn Handler + Send + Sync>
```

These types are useful at boundaries where a runtime or application needs to store implementations without knowing their concrete types.

### 9.1 Choose bounds according to the actual boundary

Avoid adding `Send + Sync` to every trait simply because the application might eventually use multiple threads.

Instead, ask how the component will be used.

- If a value is transferred to a worker thread, it generally needs `Send`.
- If shared references are used across threads, the type generally needs `Sync`.
- If a component is both transferred and shared, it may need both.
- If a component is confined to one thread, those bounds may be unnecessary.

Unnecessary bounds can exclude useful implementations and make an API harder to use.

Concurrency requirements should be part of a contract only when the component's execution model requires them.

## 10. Shared state versus message passing

There are two broad ways for components to coordinate concurrent work.

### Shared-state design

Multiple threads access a common resource through synchronization primitives.

Examples include:

- `Arc<Mutex<T>>`;
- `Arc<RwLock<T>>`;
- atomic counters and flags.

This approach is useful when multiple components genuinely need access to the same state.

Its main challenge is coordinating access without introducing excessive contention, deadlocks, or complicated invariants.

### Message-passing design

Instead of allowing multiple components to modify the same state, one component owns the state and receives messages describing requested operations.

For example, imagine a job scheduler:

- The scheduler owns the job queue.
- Worker components send requests to the scheduler.
- The scheduler decides how the queue changes.
- Workers receive results or notifications.

The scheduler becomes the single owner of the queue's mutable state.

This can simplify reasoning because there is one place where the state transitions occur.

Rust's channels and actor-style designs can support this approach. Messages crossing thread boundaries must satisfy the appropriate ownership and thread-safety requirements.

### 10.1 The actor model

An actor is a component that owns its internal state and communicates through messages.

A simplified actor architecture has three parts:

1. **State:** data owned by the actor.
2. **Messages:** requests or commands sent to the actor.
3. **Processing loop:** logic that receives messages and updates the owned state.

The actor does not need to expose its internal mutable state to every worker. Instead, other components request operations through its message interface.

This design can reduce shared mutable state, although it does not eliminate every concurrency concern. Message ordering, actor shutdown, mailbox capacity, failures, and backpressure still need deliberate handling.

Chapter 33 introduced message passing and actor-based design. Here, the important connection is that ownership and `Send` constraints help define which messages can cross thread boundaries.

## 11. Common design mistakes

### Mistake 1: Assuming `Arc<T>` makes `T` thread-safe

`Arc` protects its reference count. It does not synchronize arbitrary mutation of the contained value.

Use an appropriate synchronization mechanism when shared mutable access is required.

### Mistake 2: Replacing every `Rc<T>` with `Arc<T>`

`Arc` has different performance and concurrency characteristics. If a component is confined to one thread, `Rc` may be the simpler and more appropriate choice.

Choose based on the actual ownership and execution requirements.

### Mistake 3: Adding `Send + Sync` to every public trait

These bounds restrict which types can implement an interface.

Only require them when the intended component boundary needs cross-thread transfer or shared access.

### Mistake 4: Holding locks for too long

Long critical sections prevent other threads from accessing the protected resource.

Avoid performing unrelated work, slow I/O, or complicated callbacks while holding a lock unless the design explicitly requires it.

### Mistake 5: Assuming a mutex solves every consistency problem

A mutex prevents concurrent access to the protected data while its guard is held. It does not automatically guarantee that a sequence of operations across multiple components is logically correct.

The application must still define its invariants and transaction boundaries.

### Mistake 6: Ignoring panic and shutdown behavior

A component should define what happens when a worker panics, a lock becomes poisoned, or a thread cannot complete its task.

Concurrency architecture includes failure and lifecycle decisions, not just thread creation.

## 12. Choosing a concurrency strategy

| Requirement | Possible approach | Main consideration |
|---|---|---|
| Transfer a value to another thread | Ownership transfer with `Send` | The receiving thread becomes responsible for the value |
| Share immutable data | `Arc<T>` | The contained type must support safe shared access |
| Share mutable state | `Arc<Mutex<T>>` | Lock contention and poisoning |
| Read frequently, write occasionally | `Arc<RwLock<T>>` | Measure whether reader concurrency helps |
| Coordinate through owned messages | Channels or actors | Message ordering and lifecycle |
| Update an independent counter or flag | Atomics | Memory ordering and consistency |
| Borrow data across a bounded thread scope | Scoped threads | Threads must finish before the scope ends |

There is no universally best concurrency primitive.

The choice depends on ownership, access patterns, invariants, and the consistency guarantees the application requires.

Chapter 56 examines atomics and memory ordering in greater detail.

## 13. Exercises

1. **Add `Send + Sync` to a service trait.**  
   Define a service interface intended for use by multiple worker threads. Explain why its bounds are necessary and what they require from implementors.

2. **Find a `Rc` that cannot cross threads.**  
   Create a type containing `Rc<T>`. Explain why the containing type cannot be transferred to another thread with `thread::spawn`. Compare it with an appropriate `Arc<T>` design.

3. **Replace a thread-shared map with `Arc<RwLock<_>>`.**  
   Implement a shared map that supports concurrent readers and controlled writes. Explain why you chose `RwLock` instead of `Mutex`, and identify circumstances in which the mutex might be preferable.

4. **Explain poison and panic behavior.**  
   Describe what happens when a thread panics while holding a mutex. Explain when recovering a poisoned lock could be safe and when the application should reject the protected state.

5. **Document which component owns mutable state.**  
   Design a small concurrent job-processing system. Identify the owner of the job queue, the responsibilities of workers, and the messages exchanged between them. Explain whether shared state or message passing is the better fit.

## Chapter summary

`Send` permits ownership transfer between threads. `Sync` permits shared references to a type to be used safely across threads. These are distinct guarantees, and Rust uses them to enforce thread-safety requirements throughout a component graph.

`Arc<T>` provides shared ownership with atomic reference counting, but it does not automatically make the contained value safe for concurrent mutation. `Mutex<T>` and `RwLock<T>` provide synchronized access to shared state, while channels and actor-style designs can reduce shared mutable ownership by assigning state to a single component.

Concurrency-aware APIs should express their actual requirements rather than adding `Send + Sync` indiscriminately. A good design makes ownership, access, synchronization, and failure behavior explicit.

The next chapter examines atomic operations, synchronization trade-offs, and memory ordering. These mechanisms become relevant when a design needs coordination at a lower level than ordinary locks or message passing.