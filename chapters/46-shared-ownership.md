# Chapter 46

# Shared Ownership and Interior Mutability

## Learning objectives

By the end of this chapter, you should be able to:

- choose `Rc`, `Arc`, `RefCell`, `Mutex`, and `RwLock` according to ownership, threading, and mutation requirements;
- distinguish shared ownership from shared mutation;
- understand how interior mutability changes borrow checking from compile time to runtime;
- identify runtime borrow failures, lock poisoning, and deadlock risks;
- design components that cooperate around shared mutable state;
- understand reference cycles and use `Weak` to break ownership cycles;
- recognize when shared ownership is unnecessary and an owned update API is simpler;
- evaluate when atomic operations are sufficient instead of a mutex.

## 1. When one owner is not enough

In Chapter 44, we explored ownership transfer as a way to make component responsibilities explicit.

A component receives a value, processes it, and transfers ownership to another component.

Chapter 45 then examined borrowing: a component can temporarily access a value without becoming its owner.

Both approaches work well when the ownership relationship is straightforward.

But consider a document graph.

A document may contain multiple nodes. Several parent nodes may refer to the same child node. The child should remain alive as long as at least one component still needs it.

Moving the child from one parent to another would not represent the desired relationship.

Likewise, borrowing it from one parent may not be sufficient if the references need to remain independently stored.

We now have a different requirement:

**Multiple components must own the same value at the same time.**

This is called shared ownership.

There is a second possible requirement: those components may also need to modify the shared value.

That introduces shared mutation.

These requirements are related, but they are not identical.

Consider:

```text
              Shared Resource
                /    |    \
               v     v     v
          Component A B   C
```

All three components need the resource to remain alive.

But do they need to modify it?

- If they only read it, immutable shared ownership may be enough.
- If one component modifies it while the others only read it, synchronization or a controlled mutation API may be required.
- If several components modify it, the system needs a strategy for coordinating those changes.

Rust provides several types for expressing these relationships.

## 2. Shared ownership versus interior mutability

Before examining individual types, separate two concepts.

### Shared ownership

Shared ownership answers:

**How can multiple owners keep the same value alive?**

Rust provides:

- `Rc<T>` for reference-counted ownership in a single thread;
- `Arc<T>` for atomically reference-counted ownership that can be shared across threads when the contained type satisfies the required thread-safety bounds.

The reference count tracks how many strong owners exist.

When the final strong owner disappears, the contained value can be dropped.

### Interior mutability

Interior mutability answers:

**How can a value be modified even when access to it is through a shared reference?**

Ordinary Rust borrowing restricts mutation through `&T`.

Interior-mutability types provide controlled exceptions to that ordinary rule.

Examples include:

- `Cell<T>`;
- `RefCell<T>`;
- `Mutex<T>`;
- `RwLock<T>`;
- atomic types such as `AtomicUsize`.

These types enforce their mutation rules differently.

`RefCell<T>` checks borrowing rules at runtime.

`Mutex<T>` and `RwLock<T>` coordinate access between threads using synchronization.

Atomic types provide specific atomic operations on supported primitive values.

### The two decisions

| Question | Relevant types |
|---|---|
| Do multiple owners need to keep the value alive? | `Rc<T>`, `Arc<T>` |
| Does a single-threaded component need mutation through shared access? | `Cell<T>`, `RefCell<T>` |
| Do multiple threads need coordinated mutable access? | `Mutex<T>`, `RwLock<T>` |
| Do threads only need atomic operations on a supported value? | `Atomic*` |

These categories can be combined.

For example:

```rust
Rc<RefCell<T>>
```

provides shared ownership in one thread and runtime-checked mutation.

Meanwhile:

```rust
Arc<Mutex<T>>
```

provides shared ownership across threads and synchronized mutable access.

The combination should follow the actual requirements of the architecture.

## 3. `Rc<T>` — shared ownership in one thread

`Rc<T>` stands for reference counting.

It allows multiple owners to hold references to the same allocation.

Consider:

```rust
use std::rc::Rc;

fn main() {
    let first = Rc::new(String::from("Rust"));

    let second = Rc::clone(&first);
    let third = Rc::clone(&first);

    println!("{first}");
    println!("{second}");
    println!("{third}");

    println!("Owners: {}", Rc::strong_count(&first));
}
```

The three variables do not contain three independent copies of the string.

They hold reference-counted handles to the same allocation.

Conceptually:

```text
           Rc<String>
          /    |     \
         v     v      v
      first  second  third
           \    |    /
            Shared
             String
```

Each `Rc::clone` creates another strong owner and increments the reference count.

When an owner is dropped, the count decreases.

When the final strong owner is dropped, the allocation is released.

### Why use `Rc`?

Imagine a graphical interface.

A node in a UI tree may be referenced by multiple components:

- a layout system;
- a rendering component;
- an event-routing component.

If these components need independent ownership of the same node, `Rc<T>` can represent that relationship.

It is also useful for:

- graph structures;
- shared immutable configuration;
- compiler intermediate representations;
- single-threaded application state;
- object graphs with multiple references.

### `Rc` does not provide mutation

An `Rc<T>` allows multiple owners, but it does not automatically allow those owners to modify the contained value.

Consider:

```rust
use std::rc::Rc;

fn main() {
    let value = Rc::new(10);

    // This is not allowed:
    // *value = 20;
}
```

Why?

Because multiple owners may hold access to the same value.

If one owner could modify it without restrictions, another owner could observe changes without a controlled mutation relationship.

Rust therefore keeps ordinary mutation rules intact.

To introduce mutation through shared ownership in a single thread, we can combine `Rc` with `RefCell`.

## 4. `RefCell<T>` — runtime-checked borrowing

`RefCell<T>` provides interior mutability.

It allows a value to be borrowed immutably or mutably through a shared reference to the `RefCell`.

Unlike ordinary references, its borrowing rules are checked at runtime.

Consider:

```rust
use std::cell::RefCell;

fn main() {
    let value = RefCell::new(10);

    *value.borrow_mut() += 5;

    println!("{}", value.borrow());
}
```

The value starts at `10`.

`borrow_mut()` obtains mutable access, allowing the value to become `15`.

`borrow()` then obtains an immutable borrow for reading.

The important distinction is that `RefCell` tracks active borrows at runtime.

### Runtime borrowing rules

`RefCell<T>` enforces the familiar borrowing constraints:

- Multiple immutable borrows may coexist.
- Only one mutable borrow may exist.
- A mutable borrow cannot coexist with immutable borrows.

However, violating these rules does not produce a compile-time borrow-checking error.

It causes a runtime panic when using `borrow()` or `borrow_mut()`.

For example:

```rust
use std::cell::RefCell;

fn main() {
    let value = RefCell::new(10);

    let first = value.borrow_mut();

    // This panics because a mutable borrow is already active.
    let second = value.borrow_mut();

    println!("{first} {second}");
}
```

The second mutable borrow cannot be acquired while the first one remains active.

### `borrow()` versus `try_borrow()`

The ordinary methods panic when the borrowing rules are violated.

For APIs that should handle this condition without panicking, `RefCell` also provides fallible borrowing methods:

- `try_borrow()`;
- `try_borrow_mut()`.

They return a `Result`, allowing the caller to handle an active borrow explicitly.

This is useful when reentrant access or complex control flow might cause borrowing conflicts.

### When is `RefCell` useful?

Consider a single-threaded application in which multiple components share a graph node, and each node needs to update its own state.

`RefCell` allows controlled mutation even when the node is reached through shared ownership.

However, runtime checking introduces a responsibility: the program must be designed so that conflicting borrows are not requested.

`RefCell` does not make arbitrary mutation safe. It enforces borrowing rules dynamically.

## 5. `Rc<RefCell<T>>` — shared mutable state in one thread

The combination of `Rc` and `RefCell` is common in single-threaded graph structures.

`Rc` provides multiple owners.

`RefCell` provides runtime-checked interior mutability.

Consider the original document-graph example:

```rust
use std::rc::Rc;
use std::cell::RefCell;

#[derive(Default)]
struct Node {
    value: i32,
    children: Vec<Rc<RefCell<Node>>>,
}

fn main() {
    let leaf = Rc::new(RefCell::new(Node {
        value: 3,
        ..Default::default()
    }));

    leaf.borrow_mut().value += 1;

    assert_eq!(leaf.borrow().value, 4);
}
```

Let's examine the types:

```rust
Rc<RefCell<Node>>
```

Read from the inside out:

1. `Node` is the actual data.
2. `RefCell<Node>` allows runtime-checked mutation.
3. `Rc<RefCell<Node>>` allows multiple owners of that mutable node.

The value can be reached through multiple `Rc` handles.

Each owner can borrow the same `RefCell` according to its runtime borrowing rules.

### A graph with shared leaves

Imagine this structure:

```text
          Root A       Root B
             \          /
              \        /
               v      v
               Shared Leaf
```

Both roots can hold an `Rc` pointing to the same leaf.

If the leaf changes, both roots observe the same updated node.

This is useful when the graph genuinely contains shared nodes rather than independent copies.

### The cost of this design

`Rc<RefCell<T>>` is flexible, but it introduces runtime concerns:

- reference counting has a cost;
- borrow conflicts can panic;
- mutation can occur through multiple graph paths;
- ownership cycles can prevent values from being dropped;
- the actual mutation relationships are less visible from ordinary references.

A structure containing many `Rc<RefCell<T>>` fields may be difficult to reason about.

Do not use it merely because a graph is involved.

First determine whether nodes actually need shared ownership and mutation.

If a tree has one clear parent per child, ordinary ownership through `Box<T>` or owned child collections may be simpler.

## 6. Why `Rc<RefCell<T>>` is not thread-safe

`Rc` and `RefCell` are designed for single-threaded use.

They do not provide the synchronization required for concurrent access from multiple threads.

For example, an `Rc<RefCell<T>>` cannot simply be transferred into an independently executing thread.

Rust's `Send` and `Sync` traits express whether types can safely move between threads or be shared across threads.

`Rc<T>` is not `Send` or `Sync`.

`RefCell<T>` is also not `Sync`.

This restriction is intentional.

`Rc` uses non-atomic reference counting. `RefCell` uses runtime borrow tracking without thread synchronization.

Allowing multiple threads to update these internal structures concurrently would introduce data races.

If the architecture requires shared ownership across threads, use thread-safe alternatives.

## 7. `Arc<T>` — shared ownership across threads

`Arc<T>` stands for atomically reference-counted.

It provides shared ownership with an atomic reference count.

This allows ownership handles to be shared across threads, provided the contained type satisfies the necessary thread-safety requirements.

Consider:

```rust
use std::sync::Arc;
use std::thread;

fn main() {
    let shared = Arc::new(String::from("Rust"));

    let child = {
        let shared = Arc::clone(&shared);

        thread::spawn(move || {
            println!("{shared}");
        })
    };

    child.join().unwrap();

    println!("{shared}");
}
```

The main thread owns one `Arc`.

A cloned `Arc` is moved into the spawned thread.

Both handles keep the same string allocation alive.

When the thread finishes, its handle is dropped. The main thread still owns the original handle.

### Why atomic reference counting?

Multiple threads may create or drop `Arc` handles concurrently.

The reference count must therefore be updated using operations that are safe under concurrent access.

`Arc` uses atomic operations for this purpose.

This introduces additional overhead compared with `Rc`.

That is why `Arc` should not automatically replace `Rc` in single-threaded systems.

### Important: `Arc<T>` does not make `T` thread-safe

This distinction is essential.

`Arc` makes shared ownership thread-safe. It does not automatically make arbitrary access to the contained value safe.

For example, an `Arc<String>` can be shared between threads because `String` supports safe shared access.

But an `Arc<RefCell<T>>` does not become thread-safe simply because the outer type is `Arc`.

The inner `RefCell<T>` still does not provide synchronized access.

For shared mutation across threads, we generally need a synchronization primitive such as `Mutex<T>` or `RwLock<T>`.

## 8. `Mutex<T>` — synchronized mutable access

A mutex provides mutual exclusion.

It allows one thread at a time to hold the lock and access the protected data.

Rust's `Mutex<T>` is commonly used when multiple threads need to modify the same state.

Consider the original example:

```rust
use std::sync::{Arc, Mutex};
use std::thread;

fn main() {
    let state = Arc::new(Mutex::new(0));

    let child = {
        let state = Arc::clone(&state);

        thread::spawn(move || {
            *state.lock().unwrap() += 1;
        })
    };

    child.join().unwrap();

    assert_eq!(*state.lock().unwrap(), 1);
}
```

Let's understand the structure:

```rust
Arc<Mutex<i32>>
```

- `i32` is the shared state.
- `Mutex<i32>` provides synchronized access to that state.
- `Arc<Mutex<i32>>` allows multiple threads to own handles to the same mutex.

The spawned thread obtains a lock using:

```rust
state.lock()
```

This returns a `Result` containing a mutex guard when the lock is successfully acquired.

The guard provides access to the protected value.

The dereference operation allows the integer to be modified:

```rust
*state.lock().unwrap() += 1;
```

When the guard is dropped, the lock is released.

In the example, the child thread finishes before the main thread reads the final value.

### Why use a mutex?

Imagine a background processing service with several workers updating a shared job counter.

Without synchronization, multiple threads could attempt to modify the same state concurrently.

A mutex ensures that only one thread holds the lock at a time.

Conceptually:

```text
Worker A ----\
              \
Worker B ------> Mutex ---> Shared Counter
              /
Worker C ----/
```

Workers must acquire the lock before accessing the protected value.

This prevents unsynchronized concurrent mutation.

### Lock scope matters

A mutex guard keeps the lock held for as long as the guard remains alive.

Consider:

```rust
let mut guard = state.lock().unwrap();

*guard += 1;

// The lock is still held here.
```

The lock is released when `guard` is dropped.

You can release it earlier by using a smaller scope:

```rust
{
    let mut guard = state.lock().unwrap();
    *guard += 1;
}

// The guard has been dropped.
// Other threads can acquire the lock.
```

Keeping lock scopes short reduces unnecessary contention.

Avoid performing slow operations, blocking I/O, or unrelated work while holding a mutex unless the design specifically requires it.

### Mutex poisoning

Rust's standard `Mutex` has a poisoning mechanism.

If a thread panics while holding a mutex, the mutex may become poisoned.

A later call to `lock()` then returns an error rather than an ordinary guard.

The original example uses:

```rust
state.lock().unwrap()
```

This panics if the lock is poisoned.

That may be acceptable in a small demonstration, but production code should consider how poisoning is handled.

Possible approaches include:

- propagating the error;
- recovering the guard through the poisoning API when the application can verify the state remains valid;
- treating poisoning as a fatal consistency failure.

Poisoning is not a universal proof that the protected data is corrupted. It is a signal that a panic occurred while the lock was held, so the application should not silently assume the state is consistent.

## 9. `RwLock<T>` — multiple readers, one writer

A mutex allows only one lock holder at a time.

But many systems perform significantly more reads than writes.

Consider a service that stores configuration shared by several workers.

Workers read configuration frequently, but updates happen only occasionally.

Using a mutex means every reader must acquire exclusive access, even when no mutation is taking place.

An `RwLock<T>` supports:

- multiple simultaneous read locks;
- one exclusive write lock.

Consider:

```rust
use std::sync::RwLock;

fn main() {
    let config = RwLock::new(10);

    {
        let first_reader = config.read().unwrap();
        let second_reader = config.read().unwrap();

        println!("{first_reader} {second_reader}");
    }

    {
        let mut writer = config.write().unwrap();
        *writer = 20;
    }

    println!("{}", *config.read().unwrap());
}
```

Both readers can hold read guards simultaneously.

The writer requires exclusive access, so it cannot acquire its write lock while incompatible read or write guards remain active.

### Mutex versus RwLock

| Property | `Mutex<T>` | `RwLock<T>` |
|---|---|---|
| Multiple simultaneous readers | No | Yes |
| Exclusive writer | Yes | Yes |
| Lock acquisition | Exclusive | Shared or exclusive |
| Typical use | General shared mutation | Read-heavy shared state |
| Main consideration | Contention | Read/write contention and implementation overhead |

An `RwLock` is not automatically faster.

It has additional coordination requirements, and the exact fairness and scheduling behavior depends on the platform and implementation.

For some workloads, a simple mutex performs better.

Measure the actual workload rather than selecting `RwLock` merely because reads outnumber writes.

### When is `RwLock` useful?

Possible examples include:

- shared configuration;
- read-heavy caches;
- routing tables;
- metadata registries;
- application state with infrequent updates.

The architecture should still keep lock scopes short and avoid complicated lock acquisition patterns.

## 10. Atomic types — when a mutex is unnecessary

Sometimes shared state is much simpler than a structure containing multiple fields.

Consider a shared counter.

If the only operation required is incrementing a number, a mutex may be unnecessary.

Rust provides atomic types such as:

- `AtomicBool`;
- `AtomicI32`;
- `AtomicUsize`;
- `AtomicU64`.

For example:

```rust
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;
use std::thread;

fn main() {
    let counter = Arc::new(AtomicUsize::new(0));

    let child = {
        let counter = Arc::clone(&counter);

        thread::spawn(move || {
            counter.fetch_add(1, Ordering::Relaxed);
        })
    };

    child.join().unwrap();

    assert_eq!(counter.load(Ordering::Relaxed), 1);
}
```

The atomic increment is performed using:

```rust
counter.fetch_add(1, Ordering::Relaxed);
```

Unlike an ordinary read followed by an ordinary write, `fetch_add` performs an atomic read-modify-write operation.

The `Ordering` parameter controls the memory-ordering guarantees associated with the operation.

`Relaxed` ordering guarantees atomicity for this counter operation but does not establish synchronization with unrelated memory accesses.

For a standalone counter where only the numeric result matters, this may be sufficient.

### Atomic operations are not general-purpose locks

An atomic integer is not a replacement for a mutex protecting a complex data structure.

For example, suppose a state contains:

```rust
struct Account {
    balance: i64,
    transaction_count: usize,
}
```

If an update must modify both fields consistently, two independent atomic operations do not automatically make the combined update indivisible.

A mutex may be more appropriate.

Atomic programming also requires careful reasoning about memory ordering, visibility, and synchronization.

Chapter 56 examines atomics, synchronization, and memory ordering in greater detail.

For now, remember:

**Use atomic types when the required operation can be expressed safely through the atomic operations they provide. Use a lock when coordinated access to a larger piece of state is required.**

## 11. Ownership cycles and `Weak<T>`

Reference-counted ownership introduces an important problem: cycles.

Consider a parent-child relationship:

```text
Parent ---> Child
   ^          |
   |__________|
```

Suppose:

- the parent owns the child through `Rc`;
- the child owns the parent through another `Rc`.

Both values now keep each other alive.

Even if the rest of the application drops its references to them, their reference counts remain nonzero.

The values cannot be destroyed automatically.

This is called a reference cycle.

### A simple cycle

Conceptually:

```rust
use std::rc::Rc;
use std::cell::RefCell;

struct Node {
    next: RefCell<Option<Rc<Node>>>,
}
```

If two nodes store strong references to each other, their reference counts keep each other alive.

This can result in a memory leak.

### `Weak<T>` breaks the cycle

Rust provides `Weak<T>` for non-owning references to a reference-counted allocation.

A weak reference does not keep the value alive.

It can be upgraded to an `Rc<T>` if the allocation still exists.

Consider:

```rust
use std::rc::{Rc, Weak};

struct Parent {
    child: Option<Rc<Child>>,
}

struct Child {
    parent: Option<Weak<Parent>>,
}
```

The parent strongly owns the child.

The child keeps a weak reference to the parent.

Conceptually:

```text
Parent ----strong----> Child
   ^                      |
   |                      |
   +------weak------------+
```

The weak edge does not keep the parent alive.

If the parent is dropped and no other strong owners remain, the allocation is destroyed.

The child may still exist if another strong owner retains it, but its weak parent reference can no longer be upgraded.

### Upgrading a weak reference

A weak reference must be upgraded before accessing the value:

```rust
if let Some(parent) = weak_parent.upgrade() {
    // The parent is still alive.
}
```

If the strong reference count has reached zero, `upgrade()` returns `None`.

This is important because a weak reference does not guarantee that the referenced value still exists.

### When is `Weak` useful?

Common examples include:

- parent pointers in trees;
- observer relationships;
- caches that should not keep objects alive;
- graph edges that should not determine ownership;
- back-references between objects.

A useful design rule is:

Use strong references for ownership relationships and weak references for relationships that should not keep the referenced object alive.

## 12. Reentrancy, nested locking, and deadlocks

Synchronization solves concurrent access problems, but it introduces another class of architectural risks.

One important example is deadlock.

A deadlock occurs when threads wait indefinitely for resources held by one another.

Consider two mutexes:

```text
Thread A                 Thread B
   |                        |
   v                        v
Lock A                    Lock B
   |                        |
   v                        v
Wait for B                Wait for A
```

Thread A holds mutex A and waits for mutex B.

Thread B holds mutex B and waits for mutex A.

Neither can proceed.

### Consistent lock ordering

A common strategy is to establish a consistent lock acquisition order.

For example:

```text
Always acquire A before B.
```

Every component follows the same ordering.

This reduces the possibility of circular waiting.

However, lock ordering must be applied consistently throughout the system.

### Reentrant locking

A related problem occurs when a component tries to acquire a lock it already holds.

The standard `std::sync::Mutex` should not be treated as a reentrant mutex.

Attempting to lock it recursively from the same thread may deadlock.

For example, a function may acquire a mutex and then call another function that tries to acquire the same mutex.

```text
Function A
    |
    v
Acquire Mutex
    |
    v
Call Function B
    |
    v
Function B tries to acquire same Mutex
```

The second acquisition cannot proceed while the first guard is still held.

This is why lock ownership and lock scope should be explicit.

### Avoid calling unknown code while holding a lock

Suppose a component holds a mutex and calls an external callback.

The callback might:

- attempt to acquire the same lock;
- acquire another lock in an incompatible order;
- perform blocking I/O;
- wait for another thread that needs the lock.

This creates opportunities for deadlocks and unnecessary contention.

A safer approach is often:

1. acquire the lock;
2. read or update the necessary state;
3. extract the information needed;
4. release the lock;
5. call external code.

This is not a universal rule, but it is a useful default when designing cooperative mutable components.

## 13. Replacing shared mutation with an owned update API

Interior mutability is powerful, but sometimes the simplest solution is to avoid shared mutation entirely.

Consider a shared configuration object.

Multiple components may want to modify it.

One design is to expose:

```rust
Arc<Mutex<Config>>
```

Every component can acquire the lock and modify the configuration.

But this spreads synchronization responsibilities throughout the system.

An alternative is to let one component own the configuration and expose update operations.

Conceptually:

```text
Component A ----\
                 \
Component B ------> Configuration Owner
                 /
Component C ----/
```

Instead of directly modifying shared state, components submit update requests.

The owner processes each request and changes the state.

This resembles the actor and message-passing designs discussed in Chapter 33.

The benefits include:

- one clear mutation authority;
- fewer places that need direct access to the state;
- simpler synchronization boundaries;
- easier validation of updates;
- more predictable state transitions.

This is not always practical. Some resources genuinely require shared access.

But before introducing `Arc<Mutex<T>>`, ask whether a single owner with an update API would be simpler.

### A useful architectural distinction

Compare:

```text
Shared mutable state:
Many components can acquire a lock and mutate the value.
```

with:

```text
Owned update API:
Many components request changes from one component that owns the value.
```

The second design often makes invariants easier to enforce because mutation passes through a defined boundary.

It can also make auditing, logging, and validation more straightforward.

## 14. Choosing the right combination

The types introduced in this chapter solve different problems.

| Type | Ownership model | Mutation model | Thread suitability |
|---|---|---|---|
| `Rc<T>` | Shared ownership | Ordinary borrowing rules | Single-threaded |
| `RefCell<T>` | One owner unless combined with another type | Runtime-checked borrowing | Single-threaded |
| `Rc<RefCell<T>>` | Shared ownership | Runtime-checked mutation | Single-threaded |
| `Arc<T>` | Shared ownership | Ordinary borrowing rules | Thread-safe ownership when `T` meets required bounds |
| `Mutex<T>` | One owner unless shared through another type | Exclusive synchronized access | Thread-safe |
| `Arc<Mutex<T>>` | Shared ownership | Exclusive synchronized mutation | Thread-safe when `T` meets required bounds |
| `RwLock<T>` | One owner unless shared through another type | Multiple readers or one writer | Thread-safe |
| `Arc<RwLock<T>>` | Shared ownership | Shared reads or exclusive writes | Thread-safe when `T` meets required bounds |
| `Atomic*` | Ordinary ownership or shared through `Arc` | Specific atomic operations | Thread-safe atomic access |

### A practical selection process

Start with the ownership requirement.

**Question 1: Does the value need multiple owners?**

- No: use ordinary ownership or borrowing.
- Yes, in one thread: consider `Rc<T>`.
- Yes, across threads: consider `Arc<T>`.

**Question 2: Does the value need mutation through shared access?**

- No: shared immutable access may be enough.
- Yes, in one thread: consider `Cell<T>` or `RefCell<T>`.
- Yes, across threads: consider `Mutex<T>`, `RwLock<T>`, or atomic types.

**Question 3: What kind of mutation is required?**

- A single atomic operation on a primitive: consider an atomic type.
- General exclusive mutation: consider `Mutex<T>`.
- Many simultaneous readers and occasional writers: consider `RwLock<T>`.
- Runtime-checked single-threaded borrowing: consider `RefCell<T>`.

**Question 4: Could shared mutation be avoided?**

Consider transferring ownership, message passing, or a dedicated update API before introducing shared mutable state.

This process helps prevent unnecessary combinations of smart pointers and synchronization primitives.

## 15. Common mistakes

### Mistake 1: Assuming `Arc` makes everything thread-safe

`Arc` provides thread-safe reference counting.

The contained type must still satisfy the required `Send` and `Sync` constraints for the intended use.

### Mistake 2: Using `Rc<RefCell<T>>` everywhere

It is useful for some single-threaded graphs, but it introduces runtime borrowing and reference-counting overhead.

Ordinary ownership or immutable references may be simpler.

### Mistake 3: Holding locks for too long

Long lock scopes increase contention and create opportunities for deadlocks.

Keep critical sections focused.

### Mistake 4: Ignoring poisoning

Using `unwrap()` on every mutex lock may be acceptable in small examples, but production code should have an intentional failure policy.

### Mistake 5: Creating reference cycles

Strong reference cycles can keep allocations alive indefinitely.

Use `Weak` for non-owning relationships where appropriate.

### Mistake 6: Choosing `RwLock` without measuring

Multiple readers are useful, but the lock's overhead and scheduling behavior may outweigh the benefit.

Measure the real workload.

### Mistake 7: Using atomics for complex invariants

Atomic operations apply to specific values and operations.

They do not automatically make a multi-field state transition consistent.

### Mistake 8: Introducing shared mutation when an owner could handle updates

A single owner receiving update requests may be easier to reason about than many components modifying the same state.

## 16. Exercises

### Exercise 1 — Replace `Rc<RefCell<T>>` with `Arc<Mutex<T>>`

Take a single-threaded shared mutable example using:

```rust
Rc<RefCell<T>>
```

Redesign it to work across multiple threads using:

```rust
Arc<Mutex<T>>
```

Explain:

- why `Rc` cannot be used for this threaded design;
- why `RefCell` is insufficient;
- how the mutex changes access;
- what additional synchronization costs are introduced.

### Exercise 2 — Add reentrant locking and explain deadlock risk

Create a component that acquires a mutex and then calls another method that attempts to acquire the same mutex.

Explain why this can deadlock.

Redesign the component so that the lock is not acquired recursively.

Discuss how lock scope and API design can prevent the problem.

### Exercise 3 — Compare `RwLock` and `Mutex` for read-heavy data

Design a small benchmark involving shared configuration.

Compare:

- a `Mutex<T>` implementation;
- an `RwLock<T>` implementation.

Use a workload with frequent reads and occasional writes.

Measure performance and explain whether the additional read-sharing capability provides a practical benefit.

### Exercise 4 — Use `Weak` to remove a cycle

Create a parent-child structure using reference-counted ownership.

First, use strong references in both directions and explain why the values remain alive after external references are dropped.

Then replace one relationship with `Weak`.

Explain how `upgrade()` behaves after the strong owner disappears.

### Exercise 5 — Replace interior mutability with an owned update API

Start with a component that exposes shared mutable state through:

```rust
Arc<Mutex<T>>
```

Redesign it so that one component owns the state and other components submit update requests.

Explain:

- where mutation authority now resides;
- how validation becomes easier;
- which synchronization requirements remain;
- whether the new architecture is more suitable for the system.

### Exercise 6 — Choose a synchronization primitive

Design a shared statistics component with these requirements:

- several threads update a counter;
- multiple threads read the current count;
- the count is independent of other application state.

Compare a mutex-protected counter with an atomic counter.

Explain which operations need to be atomic and whether a mutex provides any useful additional guarantees.

### Exercise 7 — Diagnose an ownership cycle in a graph

Design a graph in which nodes hold references to their neighbors.

Identify which relationships represent ownership and which merely represent navigation.

Use strong and weak references accordingly.

Explain how your design ensures that unused nodes can eventually be dropped.

## Chapter summary

Shared ownership answers who keeps a value alive when multiple components need it.

Interior mutability answers how a value can be modified through shared access.

`Rc<T>` provides reference-counted ownership within a single thread. `RefCell<T>` provides runtime-checked borrowing. Together, `Rc<RefCell<T>>` can represent shared mutable graph nodes in single-threaded applications.

`Arc<T>` provides atomically reference-counted ownership suitable for sharing across threads when its contents satisfy the necessary thread-safety requirements. `Mutex<T>` provides exclusive synchronized access, while `RwLock<T>` supports multiple readers or one writer.

Atomic types provide specific atomic operations when a larger lock is unnecessary.

Reference cycles can prevent reference-counted values from being dropped. `Weak<T>` provides non-owning references that do not keep the allocation alive.

Every shared-state design introduces trade-offs involving synchronization, runtime checks, reference counting, and failure handling.

Before introducing shared mutation, consider whether a single owner with an explicit update API would produce a simpler architecture.

The central principle is:

**Shared ownership determines who keeps a value alive. Interior mutability determines how shared access can change it. Choose each independently and only when the architecture requires it.**

### Connection to the next chapter

This chapter examined the behavior of `Rc`, `Arc`, `RefCell`, `Mutex`, and `RwLock` as individual mechanisms.

Chapter 47, *Smart Pointers as Architectural Choices*, takes a broader perspective.

It examines `Box`, `Rc`, `Arc`, and `Weak` as architectural tools for representing ownership, indirection, and graph relationships, including when a smart pointer is necessary and when ordinary ownership is simpler.