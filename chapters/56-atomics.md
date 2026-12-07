# Chapter 56

# Atomic Operations and Synchronization Trade-offs

## Learning objectives

By the end of this chapter, you should be able to:

- use atomic types for counters, flags, and simple coordination;
- understand what atomicity guarantees and what it does not;
- explain memory-ordering levels conceptually;
- distinguish `Relaxed`, `Acquire`, `Release`, `AcqRel`, and `SeqCst`;
- choose between locks, atomics, and channels;
- recognize when a compound invariant requires synchronization beyond one atomic value;
- understand contention and cache-related performance concerns;
- avoid memory-ordering mistakes by starting from a clear correctness requirement.

## 1. Why atomic operations exist

In concurrent programs, multiple threads may access the same data.

When those accesses involve mutation, the program must coordinate them so that operations do not interfere with one another.

Consider a shared counter:

```rust
let mut counter = 0;

counter += 1;
```

This operation looks simple, but incrementing a value conceptually involves multiple steps:

1. Read the current value.
2. Calculate the incremented value.
3. Write the new value.

If two threads perform these steps concurrently without synchronization, both might read the same original value and overwrite each other's updates.

A mutex can protect the entire operation. However, some coordination tasks involve a single value, such as a request counter or a stop flag. Rust provides atomic types for these situations.

An atomic operation is performed as one indivisible operation with respect to other operations on the same atomic location.

For example, an atomic increment can update a shared counter without exposing a separate read-and-write sequence to competing threads.

Rust provides atomic types through:

```rust
use std::sync::atomic::{
    AtomicBool,
    AtomicUsize,
    Ordering,
};
```

Common atomic types include:

- `AtomicBool`
- `AtomicUsize`
- `AtomicIsize`
- `AtomicU8`, `AtomicU16`, `AtomicU32`, and `AtomicU64`
- Corresponding signed integer types

Their availability depends on the target platform's atomic support. Atomic operations are not necessarily available for every integer width on every architecture.

## 2. Building an atomic counter

Suppose a server needs to count how many requests it has received.

The counter is shared by multiple worker threads. Each worker should be able to increment it without losing updates.

```rust
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::thread;

fn main() {
    let requests = Arc::new(AtomicUsize::new(0));

    let mut handles = Vec::new();

    for _ in 0..4 {
        let requests = Arc::clone(&requests);

        let handle = thread::spawn(move || {
            for _ in 0..1_000 {
                requests.fetch_add(1, Ordering::Relaxed);
            }
        });

        handles.push(handle);
    }

    for handle in handles {
        handle.join().unwrap();
    }

    println!("Requests: {}", requests.load(Ordering::Relaxed));
}
```

The counter is shared using `Arc<AtomicUsize>`.

The important operation is:

```rust
requests.fetch_add(1, Ordering::Relaxed);
```

`fetch_add` atomically adds the supplied value and returns the previous value.

The update cannot be lost merely because another thread performs the same atomic operation at the same time.

### 2.1 Why `Relaxed` is sufficient here

The counter is only recording a number.

The program does not use the counter to publish another piece of data or to establish an ordering relationship between different memory operations.

Each increment must be atomic, but the program does not require additional synchronization.

That makes `Ordering::Relaxed` appropriate.

The counter's value is still atomic. Relaxed ordering does not turn an atomic operation into an ordinary unsynchronized memory access.

It simply provides fewer ordering guarantees.

This distinction is central to understanding memory ordering.

## 3. Atomicity versus memory ordering

Atomicity and memory ordering are related, but they are not the same thing.

**Atomicity** concerns the indivisibility of an operation on an atomic location.

**Memory ordering** concerns the relationships between that operation and other memory operations across threads.

An atomic operation can be indivisible while providing very little ordering for other data.

For example:

```rust
counter.fetch_add(1, Ordering::Relaxed);
```

The increment is atomic. However, it does not establish a happens-before relationship for unrelated memory accesses.

This matters because modern CPUs and compilers are allowed to reorder or delay the visibility of operations when the program's synchronization rules permit it.

A program that works on one processor may fail on another if it relies on ordering guarantees it never actually requested.

Rust exposes memory-ordering options so that programmers can express the relationships their algorithms require.

## 4. Understanding happens-before

A *happens-before* relationship describes an ordering guarantee between operations.

It allows a program to reason about which writes must become visible to another thread after a synchronization event.

Consider a producer thread that initializes some data and then announces that the data is ready.

A consumer thread waits for that announcement and then reads the data.

Conceptually:

<escape>
Producer thread                 Consumer thread

write data                      wait for ready
publish ready                   observe ready
                                read data
</escape>

The consumer must not merely observe that the ready flag changed. It must also be guaranteed to observe the data written before publication.

This is where Acquire and Release ordering become useful.

### 4.1 Release ordering

A release operation establishes an ordering boundary for operations that occur before it.

When a thread performs a release store, earlier writes become visible to a thread that subsequently observes that store through a matching acquire operation.

Think of Release as publishing preceding work.

### 4.2 Acquire ordering

An acquire operation establishes an ordering boundary for operations that occur after it.

When a thread performs an acquire load and observes a value written by a release operation, subsequent operations are ordered after that synchronization.

Think of Acquire as receiving published work.

The two orderings are commonly used together:

- The producer publishes with `Release`.
- The consumer observes with `Acquire`.

The synchronization depends on the acquire operation actually observing the value from the release operation, or an appropriate release sequence. Merely using the two orderings somewhere in a program does not automatically synchronize unrelated operations.

## 5. Publishing data with Acquire and Release

Consider a component that prepares a configuration and then informs another thread that it is ready.

```rust
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;

fn main() {
    let ready = Arc::new(AtomicBool::new(false));
    let configuration = Arc::new(String::from("production"));

    let producer_ready = Arc::clone(&ready);
    let producer_config = Arc::clone(&configuration);

    let producer = thread::spawn(move || {
        // The configuration is available before publication.
        println!("Preparing: {producer_config}");

        producer_ready.store(true, Ordering::Release);
    });

    let consumer_ready = Arc::clone(&ready);
    let consumer_config = Arc::clone(&configuration);

    let consumer = thread::spawn(move || {
        while !consumer_ready.load(Ordering::Acquire) {
            thread::yield_now();
        }

        println!("Using: {consumer_config}");
    });

    producer.join().unwrap();
    consumer.join().unwrap();
}
```

The release store publishes the producer's preceding operations. The acquire load that observes `true` establishes the synchronization relationship.

This example uses immutable shared configuration, so the string can be read safely from both threads.

The flag is the synchronization signal. It does not itself protect arbitrary mutation of the configuration.

If the producer needed to mutate shared data before publishing it, the data's ownership and access rules would also need to make that mutation safe. Acquire and Release do not permit unsynchronized mutable access to ordinary memory.

### 5.1 A stop flag

A stop flag is another common use case.

A worker periodically checks whether it should stop:

```rust
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::Duration;

fn main() {
    let stop = Arc::new(AtomicBool::new(false));

    let worker_stop = Arc::clone(&stop);

    let worker = thread::spawn(move || {
        while !worker_stop.load(Ordering::Relaxed) {
            // Perform a small unit of work.
            thread::sleep(Duration::from_millis(50));
        }

        println!("Worker stopped");
    });

    thread::sleep(Duration::from_millis(200));

    stop.store(true, Ordering::Relaxed);

    worker.join().unwrap();
}
```

Here the flag communicates only whether the worker should continue.

It does not publish other data. Therefore, `Relaxed` ordering is sufficient for this simple signaling requirement.

If observing the flag must also guarantee visibility of other writes, the design needs an appropriate synchronization relationship, such as Release and Acquire.

The choice depends on what observing the flag is supposed to guarantee.

## 6. The available memory orderings

Rust exposes five memory-ordering variants.

| Ordering | Main guarantee | Typical use |
|---|---|---|
| `Relaxed` | Atomicity without additional synchronization ordering | Independent counters and statistics |
| `Acquire` | Orders subsequent operations after an observed release | Receiving published data |
| `Release` | Orders preceding operations before publication | Publishing data or state |
| `AcqRel` | Combines Acquire and Release semantics | Read-modify-write synchronization |
| `SeqCst` | Acquire/Release semantics plus a single total order among sequentially consistent operations | Simpler global ordering when required |

These orderings are not simply performance levels. They express different correctness guarantees.

### 6.1 Relaxed

```rust
counter.fetch_add(1, Ordering::Relaxed);
```

Use Relaxed when the atomic value itself is all that needs to be coordinated.

Examples include:

- request counters;
- statistics;
- independent event counts;
- approximate progress metrics where the atomic value itself remains valid.

Relaxed operations do not establish a happens-before relationship for other memory accesses.

### 6.2 Acquire

```rust
let ready = flag.load(Ordering::Acquire);
```

Acquire is used for loads that need to observe data published by another thread.

When the load observes a value from a corresponding release operation, it establishes the synchronization relationship.

Acquire is not valid for an ordinary atomic store.

### 6.3 Release

```rust
flag.store(true, Ordering::Release);
```

Release is used for stores that publish preceding work.

It is not valid for an ordinary atomic load.

### 6.4 AcqRel

Some atomic operations both read and modify a value.

For example, `compare_exchange` conditionally changes a value after checking its current state.

When the operation needs both acquire and release semantics, `AcqRel` can be appropriate.

```rust
use std::sync::atomic::{AtomicUsize, Ordering};

fn main() {
    let state = AtomicUsize::new(0);

    let result = state.compare_exchange(
        0,
        1,
        Ordering::AcqRel,
        Ordering::Acquire,
    );

    println!("{result:?}");
}
```

The operation attempts to change the state from `0` to `1`.

- On success, the read-modify-write operation has Acquire and Release semantics.
- On failure, the operation only performs a load, which uses the specified failure ordering.

The failure ordering cannot be `Release` or `AcqRel`, because a failed comparison does not perform a store.

### 6.5 Sequential consistency

`SeqCst` is the strongest ordering exposed by Rust's ordinary atomic ordering API.

```rust
flag.store(true, Ordering::SeqCst);
```

It provides Acquire/Release semantics as appropriate for the operation, while also placing sequentially consistent operations into one total order observed consistently by all threads.

This can make concurrent reasoning easier.

However, `SeqCst` does not automatically make an incorrectly designed algorithm correct. The program still needs a valid synchronization design.

It is a useful default when the algorithm requires sequential consistency and the performance cost has not been shown to matter.

## 7. Compare-and-exchange operations

Some algorithms need to update a value only if it still has an expected value.

For example, a component may want to transition a state from `0` to `1`, but only if no other thread has already changed it.

A normal load followed by a store is not sufficient:

```rust
// Conceptually unsafe as a concurrent state transition:
if state.load(Ordering::Relaxed) == 0 {
    state.store(1, Ordering::Relaxed);
}
```

Another thread could change the value between the load and the store.

Rust provides `compare_exchange`:

```rust
use std::sync::atomic::{AtomicUsize, Ordering};

fn main() {
    let state = AtomicUsize::new(0);

    match state.compare_exchange(
        0,
        1,
        Ordering::SeqCst,
        Ordering::SeqCst,
    ) {
        Ok(previous) => {
            println!("Transitioned from {previous}");
        }
        Err(current) => {
            println!("State was already {current}");
        }
    }
}
```

The comparison and conditional update happen as one atomic read-modify-write operation.

This is useful for:

- claiming a resource;
- changing a state exactly once;
- implementing lock-free coordination;
- updating a shared value only when its previous state matches expectations.

### 7.1 The compare-exchange loop

Sometimes the desired new value depends on the current value.

A common approach is to retry until the update succeeds:

```rust
use std::sync::atomic::{AtomicUsize, Ordering};

fn increment_safely(counter: &AtomicUsize) {
    let mut current = counter.load(Ordering::Relaxed);

    loop {
        let next = current + 1;

        match counter.compare_exchange_weak(
            current,
            next,
            Ordering::Relaxed,
            Ordering::Relaxed,
        ) {
            Ok(_) => break,
            Err(actual) => current = actual,
        }
    }
}
```

`compare_exchange_weak` is allowed to fail spuriously, even when the value has not changed. This is why it is commonly used inside a retry loop.

For a simple counter, `fetch_add` is clearer and should be preferred. The loop is useful for understanding how more complicated atomic updates are constructed.

### 7.2 The ABA problem

Compare-and-exchange algorithms have a subtle hazard called the ABA problem.

Imagine a thread observes a value `A`. Another thread changes it to `B` and later changes it back to `A`.

The first thread performs a comparison and sees `A` again. It may incorrectly assume that nothing changed.

The value is the same, but its history is different.

This matters when the correctness of an algorithm depends on the identity or history of a resource rather than merely its current numeric representation.

Solutions depend on the data structure and may involve version counters, tagged state, or a different synchronization design.

Atomic compare-and-exchange is a building block, not a complete concurrency architecture.

## 8. When an atomic is not enough

An atomic operation coordinates an individual atomic location. It does not automatically protect a collection of related fields or a multi-step business invariant.

Consider a bank account:

```rust
struct Account {
    balance: u64,
    transaction_count: u64,
}
```

A withdrawal might need to:

1. Check that the balance is sufficient.
2. Subtract the requested amount.
3. Increment the transaction count.
4. Record the transaction.

These operations form one logical state transition.

Making `balance` and `transaction_count` separate atomics does not automatically make the whole transition indivisible.

Another thread could observe an intermediate state, or competing withdrawals could violate the account's invariant.

A mutex is often the better choice:

```rust
use std::sync::Mutex;

struct Account {
    balance: u64,
    transaction_count: u64,
}

fn withdraw(
    account: &Mutex<Account>,
    amount: u64,
) -> Result<(), &'static str> {
    let mut state = account.lock().map_err(|_| "account lock poisoned")?;

    if state.balance < amount {
        return Err("insufficient funds");
    }

    state.balance -= amount;
    state.transaction_count += 1;

    Ok(())
}
```

The lock protects the complete state transition.

The important design principle is:

**Choose synchronization according to the invariant you need to protect, not according to the number of fields you can convert into atomic types.**

If several operations must be observed as one logical change, use a synchronization strategy that protects the whole operation.

## 9. Choosing between atomics, locks, and channels

These mechanisms solve related but different problems.

### 9.1 Atomics

Atomics are useful when the shared state is small and the required operation maps naturally to an atomic primitive.

Examples:

- counters;
- flags;
- state transitions;
- simple coordination protocols.

They are especially useful when the algorithm requires low-level control over concurrent updates.

However, complicated atomic algorithms are difficult to reason about and maintain.

### 9.2 Mutex

A mutex protects a critical section.

It is usually the clearest choice when multiple operations must preserve a shared invariant.

Examples:

- updating a shared map;
- modifying a multi-field structure;
- maintaining a queue;
- changing related application state.

A mutex does not mean the program is poorly designed. It is often the correct abstraction.

### 9.3 RwLock

A read-write lock permits multiple readers or one writer.

It can help when a resource is read frequently and modified infrequently.

However, read-write locks have their own coordination costs. Use them when the access pattern justifies them, not merely because reads outnumber writes in theory.

### 9.4 Channels

Channels transfer messages between components.

Instead of sharing mutable state directly, one component can own that state and process incoming messages.

For example, a job scheduler can own its queue and receive commands from worker threads.

This design can eliminate the need for multiple threads to modify the queue directly.

Channels are especially useful when the architecture is naturally based on requests, events, and ownership transfer.

Chapter 33 introduced message passing and actor-based design. Chapter 55 connected that approach to `Send` and `Sync`. This chapter adds atomics as a lower-level coordination tool.

### 9.5 Comparison

| Mechanism | Best suited for | Main trade-off |
|---|---|---|
| Atomics | Individual values and low-level coordination | Memory-ordering complexity |
| Mutex | Shared mutable state and compound invariants | Lock contention and possible deadlocks |
| RwLock | Read-heavy shared state | More complicated coordination and workload sensitivity |
| Channels | Message-oriented ownership and coordination | Message overhead, queue capacity, and lifecycle |
| Actor-style ownership | State owned by one component | Message processing and actor lifecycle |

The simplest mechanism that correctly expresses the required invariant is usually the best starting point.

## 10. Contention and performance

Atomic operations are not automatically faster than mutexes.

When multiple threads repeatedly update the same atomic variable, they compete for access to the same memory location.

This is called contention.

For example, a global request counter may become a bottleneck if every worker increments it at a very high frequency.

Even though the increment itself is atomic, the underlying cache-coherence system must coordinate access to the memory location.

### 10.1 Cache coherence

Modern processors use multiple levels of cache to avoid repeatedly accessing main memory.

When multiple cores modify the same memory location, cache-coherence mechanisms coordinate which core can perform the write.

A heavily shared atomic value can cause cache-line ownership to move between cores repeatedly.

This can reduce throughput even when the algorithm is logically correct.

### 10.2 False sharing

False sharing occurs when independent variables occupy the same cache line and are frequently modified by different cores.

The variables are logically unrelated, but the hardware coordinates access at cache-line granularity.

As a result, modifying one variable can interfere with another variable that happens to share its cache line.

This is a performance issue, not necessarily a correctness issue.

Padding or separating frequently modified data can sometimes help, but such optimizations should follow measurement rather than assumption.

### 10.3 Sharded counters

A global counter may not need to be updated on every event.

One alternative is to maintain separate counters for different workers or groups and aggregate them periodically.

This reduces competition for one shared location at the cost of more complicated aggregation and potentially delayed observations.

The correct approach depends on whether the application needs an exact immediate total or only an eventual statistical value.

## 11. Practical rules for choosing memory orderings

Memory ordering is one of the easiest places to introduce subtle concurrency bugs.

A useful decision process is:

1. Identify the atomic value.
2. Identify what the value represents.
3. Determine whether it only needs to be updated atomically.
4. Determine whether observing it must also make other data visible.
5. Choose the weakest ordering that correctly expresses that requirement.
6. Review the complete synchronization protocol, not one operation in isolation.

A few practical guidelines:

- Use `Relaxed` for independent counters and flags when no other memory visibility guarantee depends on them.
- Use `Release` when publishing preceding work.
- Use `Acquire` when consuming work published through the matching release operation.
- Use `AcqRel` for read-modify-write operations that need both guarantees.
- Use `SeqCst` when a single total order among sequentially consistent operations is part of the algorithm's requirements.

Start with `SeqCst` when you are learning or when the algorithm needs sequential consistency. Do not weaken it merely to make the code appear more optimized.

A weaker ordering is an optimization only if it preserves correctness and improves the relevant workload.

Also remember that memory ordering does not replace ownership rules. An atomic flag cannot make an otherwise invalid data race safe.

## 12. Common mistakes

### Mistake 1: Treating `Relaxed` as non-atomic

Relaxed operations remain atomic.

They simply do not establish additional synchronization ordering for other memory operations.

### Mistake 2: Assuming Acquire and Release synchronize automatically

They must participate in a valid synchronization relationship, such as an acquire load observing a value written by a release store.

Using Acquire in one place and Release somewhere else does not automatically synchronize the entire program.

### Mistake 3: Replacing a mutex with multiple atomics

Several atomic fields do not automatically preserve a multi-field invariant.

Protect the complete state transition when the operations must remain logically indivisible.

### Mistake 4: Choosing weaker ordering without an argument

A program may appear to work on one machine while relying on an ordering guarantee that does not exist.

Every nontrivial ordering choice should have a clear explanation.

### Mistake 5: Assuming atomics are always faster

Contention, cache-coherence traffic, and the complexity of the algorithm can outweigh the benefit of avoiding a mutex.

Measure the actual workload.

### Mistake 6: Building a lock-free algorithm without understanding its failure modes

Compare-and-exchange loops, ABA hazards, memory reclamation, and progress guarantees require careful reasoning.

Lock-free code is not automatically simpler or more scalable than a mutex-based implementation.

## 13. Exercises

1. **Implement an atomic request counter.**  
   Create a counter shared by several worker threads. Increment it concurrently and read the final result. Explain why `Relaxed` is sufficient when the counter is used only for statistics.

2. **Add an atomic stop flag.**  
   Create a worker that periodically checks an atomic flag. Let another thread request shutdown. Explain whether `Relaxed` or Acquire/Release is appropriate for the specific behavior you implemented.

3. **Explain why increment and state update need a lock.**  
   Design a component with two related fields. Explain why making both fields atomic does not necessarily preserve their invariant. Identify the critical section that needs protection.

4. **Compare channel and atomic stop mechanisms.**  
   Implement or describe two shutdown designs: one using an atomic flag and another using a channel. Compare their ownership, notification, and lifecycle behavior.

5. **Review every atomic ordering choice.**  
   Inspect a concurrent component and document why each atomic operation uses its selected ordering. Identify which operations could use `Relaxed` and which require synchronization.

## Chapter summary

Atomic operations provide indivisible updates to individual shared memory locations. They are useful for counters, flags, and carefully designed coordination protocols.

Memory ordering determines how atomic operations relate to other memory accesses. `Relaxed` provides atomicity without additional synchronization ordering. Acquire and Release establish synchronization when correctly paired. `AcqRel` combines both guarantees for suitable read-modify-write operations, while `SeqCst` additionally imposes a single total order on sequentially consistent operations.

Atomics are not substitutes for every synchronization primitive. Mutexes protect compound invariants, read-write locks support shared reader access, and channels coordinate components through message passing and ownership transfer.

Performance also matters: contention, cache coherence, and false sharing can make a theoretically lightweight atomic operation expensive in practice.

Start with a clear consistency requirement, choose the simplest primitive that preserves it, and optimize only after measuring the actual workload.

The next chapter examines async traits and component architecture, connecting concurrency guarantees with asynchronous interfaces, futures, and runtime requirements.