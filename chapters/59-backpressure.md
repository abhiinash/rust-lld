# Chapter 59

# Backpressure and Bounded Communication

## Learning objectives

By the end of this chapter, you should be able to:

- explain bounded queues and producer pressure;
- distinguish queue capacity from worker concurrency and total in-flight work;
- choose blocking, dropping, and rejecting behavior;
- use bounded channels and semaphores;
- propagate backpressure across component boundaries;
- measure queue depth, waiting time, throughput, and worker capacity;
- choose queue sizes using workload measurements;
- design retries without creating additional overload;
- recognize when buffering merely hides a capacity problem.

## 1. The producer that outruns the consumer

Imagine an event ingestion service.

It receives events from clients and forwards them to workers for processing. During normal operation, incoming events arrive at roughly the same rate that workers complete them.

Then traffic increases.

The producers begin generating events faster than the workers can process them. The difference accumulates somewhere in the system.

If the application uses an unbounded queue, incoming events continue to accumulate in memory. The system may appear healthy initially because producers are not being slowed down. Eventually, however, memory consumption grows, processing latency increases, and the application may run out of memory.

An unbounded queue does not solve overload. It postpones the moment when overload becomes visible.

This is the problem backpressure addresses.

**Backpressure is a mechanism through which limited downstream capacity influences how much work upstream components are allowed to produce or submit.**

Instead of accepting unlimited work, a system makes its capacity constraints visible.

## 2. Producer-consumer architecture

A producer creates work. A consumer receives and processes it.

```text
Producer
   |
   v
Message queue
   |
   v
Consumer
```

The queue separates production from consumption. This is useful because the producer and consumer do not need to execute at exactly the same rate at every instant.

A queue absorbs temporary differences.

For example:

- a producer may receive a short burst of events;
- a worker may temporarily spend longer processing a request;
- multiple producers may submit work to a smaller worker pool.

The queue provides temporary storage between these components.

However, a queue cannot increase the consumer's processing capacity. If the average arrival rate remains greater than the average completion rate, the queue continues to fill.

Let:

- \(\lambda\) = average arrival rate;
- \(\mu\) = average processing or completion rate.

If:

\[
\lambda < \mu
\]

the consumer has enough average capacity to keep up with incoming work.

If:

\[
\lambda > \mu
\]

work accumulates over time unless the system reduces arrivals, increases processing capacity, or discards/rejects some work.

Even when average arrival rate is below average service capacity, bursts can temporarily fill a queue. This is why capacity and overload policy still matter.

## 3. Why bounded queues matter

A bounded queue has a maximum number of buffered messages.

Suppose an event-processing system uses a queue with capacity 32:

```text
Producer
   |
   v
+----------------------+
| Bounded queue        |
| Capacity: 32         |
+----------------------+
   |
   v
Worker
```

The queue can temporarily hold up to 32 messages.

When the queue becomes full, the system must decide what happens to the next message.

This is where the overload policy becomes part of the architecture.

A bounded queue gives the system a predictable limit on buffered message count. It does not automatically bound:

- the memory occupied by each message;
- the number of producer tasks waiting to submit messages;
- work already removed from the queue but still being processed;
- buffers held by network connections;
- requests waiting in other queues;
- work retained by upstream components.

A system needs to consider the entire path of a request, not just one queue.

### The original Rust example

Rust's standard library provides `std::sync::mpsc::sync_channel`, which creates a synchronous bounded channel.

```rust
use std::sync::mpsc;
use std::thread;

fn main() {
    let (sender, receiver) = mpsc::sync_channel::<u64>(32);

    thread::spawn(move || {
        for value in receiver {
            println!("{value}");
        }
    });

    sender.send(1).unwrap();
}
```

The channel has a buffer capacity of 32 messages.

When the buffer becomes full, a call to `send` waits until the receiver consumes a message and frees capacity.

This is an important property: the producer experiences the consumer's limited capacity rather than continuing to submit unlimited buffered messages.

The standard library's synchronous channel is suitable for communication between threads. Its `send` method can block the calling thread, so it should not be used as a blocking operation inside an asynchronous executor worker.

A capacity of zero is also supported by `sync_channel`. It creates a rendezvous channel: a send cannot complete until a receiver is ready to receive the message.

## 4. Choosing an overload policy

A full queue forces a decision. There is no universally correct response because different systems have different delivery requirements.

The original five policies are:

1. Block.
2. Reject.
3. Drop.
4. Buffer by priority.
5. Retry.

Each represents a different contract between producers and consumers.

### 4.1 Block: apply pressure to the producer

The producer waits until the queue has available capacity.

```text
Producer
   |
   v
Bounded queue [FULL]
   |
   v
Producer waits
   |
   v
Consumer processes a message
   |
   v
Queue capacity becomes available
   |
   v
Producer continues
```

Blocking naturally propagates pressure upstream.

The producer cannot continue at its original rate while the consumer is unable to accept more work.

This is useful when:

- messages must not be discarded;
- producers can tolerate waiting;
- the system can safely slow down upstream work;
- the producer and consumer share a compatible execution model.

However, blocking can also create problems.

If a thread blocks while holding a lock, another thread may be unable to make the progress required to free queue capacity. This can cause deadlocks.

Similarly, blocking a runtime worker thread in asynchronous applications can prevent unrelated tasks from making progress.

Use asynchronous waiting with an async channel when working in an async runtime.

### 4.2 Reject: refuse work when capacity is unavailable

Instead of waiting, the producer receives an error indicating that the system cannot accept the message.

This is useful for:

- HTTP APIs that return an overload response;
- services with strict request deadlines;
- systems that prefer immediate failure over unpredictable waiting;
- admission-control boundaries.

For example, an API might respond with HTTP `429 Too Many Requests` when a client exceeds a rate limit, or HTTP `503 Service Unavailable` when the service temporarily cannot accept work.

The important distinction is that rejection is an explicit result. The caller can decide whether to retry, report failure, or route the work elsewhere.

A rejected request should not be silently treated as successful.

### 4.3 Drop: discard work deliberately

Some workloads can tolerate losing messages.

Examples include:

- intermediate telemetry samples;
- redundant UI updates;
- low-priority debug information;
- periodic measurements where the next sample supersedes the previous one.

Suppose a monitoring service receives temperature measurements every few milliseconds. If the dashboard only displays the latest value, retaining every old measurement may be unnecessary.

Dropping old or incoming samples can be reasonable.

However, this policy is dangerous for operations that represent durable business actions.

Dropping a payment instruction, order update, or account transaction is not an acceptable default.

A system should define which messages are lossy and which must be preserved.

### 4.4 Buffer by priority

Not all work has equal importance.

A service might process:

- critical security events;
- normal user requests;
- background maintenance work.

A priority-based queue can reserve capacity or processing preference for important work.

But priority does not remove the need for a bound.

If every priority queue is unbounded, the system can still exhaust memory.

Priority systems also need to consider starvation. If high-priority work arrives continuously, low-priority work may never execute.

Possible policies include:

- separate capacity limits per priority;
- weighted scheduling;
- reserved capacity for critical work;
- aging, where waiting work gradually gains priority.

The policy should be explicit because priority affects latency and fairness.

### 4.5 Retry: attempt again under a controlled budget

A producer may retry when a queue or service temporarily refuses work.

Retries can be useful when capacity is expected to become available shortly.

But retries can make overload worse.

Imagine a service already struggling to process 1,000 requests per second. If every failed request is retried repeatedly, the system receives additional traffic precisely when it has the least spare capacity.

A safe retry policy needs:

- a maximum number of attempts;
- a total time budget or deadline;
- exponential backoff where appropriate;
- jitter to avoid synchronized retries;
- clear handling of permanent versus temporary errors;
- idempotency or deduplication where repeated execution could cause side effects.

A retry policy without a limit can become an unbounded source of additional work.

## 5. Bounded asynchronous channels

Thread-based channels and async channels have different waiting behavior.

In asynchronous applications, a bounded async channel allows a sender to wait for capacity without blocking the executor thread.

For example, Tokio provides a bounded multi-producer, single-consumer channel:

```rust
use tokio::sync::mpsc;

async fn producer(
    sender: mpsc::Sender<u64>,
) -> Result<(), mpsc::error::SendError<u64>> {
    for value in 0..100 {
        sender.send(value).await?;
    }

    Ok(())
}

async fn consumer(mut receiver: mpsc::Receiver<u64>) {
    while let Some(value) = receiver.recv().await {
        println!("processing {value}");
    }
}
```

A channel created with `mpsc::channel(32)` can buffer up to 32 messages.

When the buffer is full, `send(value).await` waits for capacity to become available.

The producer task is suspended while waiting. The executor can continue running other tasks.

This is fundamentally different from blocking an operating-system thread.

### Non-blocking submission with `try_send`

Sometimes waiting is not desirable.

Tokio provides `try_send`, which attempts to submit a message immediately:

```rust
match sender.try_send(value) {
    Ok(()) => {
        // Message accepted.
    }
    Err(mpsc::error::TrySendError::Full(value)) => {
        // Queue is full.
        // Apply an explicit overload policy.
        let _ = value;
    }
    Err(mpsc::error::TrySendError::Closed(value)) => {
        // Receiver is no longer available.
        let _ = value;
    }
}
```

There are two important failure cases:

- `Full`: the receiver exists, but the queue has no available capacity.
- `Closed`: the receiving side has been closed or dropped.

These failures should not be treated as equivalent.

A full queue indicates temporary capacity pressure. A closed channel indicates that the receiving component is no longer accepting messages.

The caller must decide what to do with the rejected value.

### Reserving capacity before producing expensive work

Sometimes constructing a message is expensive.

For example, a producer might need to serialize a large object before sending it. If the queue is already full, performing that work first wastes CPU and memory.

Tokio's bounded sender provides `reserve` and `try_reserve` operations.

The general sequence is:

1. Acquire a channel slot.
2. Construct the message.
3. Submit it using the reserved capacity.

This is useful when message construction is expensive and capacity should be secured before doing that work.

A reservation must not be held indefinitely. Holding capacity without promptly sending or releasing it reduces the space available to other producers.

## 6. Queue capacity is not worker concurrency

A bounded queue limits buffered messages. It does not necessarily limit how many messages workers process simultaneously.

Consider:

```text
Producer
   |
   v
Queue [Capacity: 32]
   |
   v
Worker pool [Concurrency: 8]
   |
   v
External service
```

The queue can hold up to 32 waiting messages, while eight workers may be processing messages at the same time.

These are two different limits:

- **Queue capacity:** how much work can wait.
- **Worker concurrency:** how much work can be processed simultaneously.

A service may need both.

If the queue capacity is 32 and the worker concurrency is 8, the system can have approximately 40 messages represented at these two stages, excluding other buffers and work held upstream.

A semaphore is one way to limit concurrent access to a resource.

### Semaphores

A semaphore maintains a number of permits.

A task must acquire a permit before entering the protected section. When it finishes, the permit is released.

Tokio provides an asynchronous semaphore:

```rust
use tokio::sync::Semaphore;
use std::sync::Arc;

async fn process_job(
    semaphore: Arc<Semaphore>,
    job: Job,
) {
    let permit = semaphore.acquire().await.unwrap();

    process(job).await;

    drop(permit);
}
```

If the semaphore has eight permits, at most eight tasks can hold permits simultaneously.

The permit is released when it is dropped.

This example illustrates the concurrency limit. A production implementation should also define shutdown behavior and handle a closed semaphore instead of unconditionally unwrapping.

A semaphore is not a queue replacement. It limits access to a resource, while a bounded channel controls buffered communication.

Using a semaphore alone can still leave a large number of tasks waiting to acquire permits. If those tasks are created without a bound, memory and scheduling pressure can grow elsewhere.

### Combining both

A more controlled architecture uses:

- a bounded queue for waiting messages;
- a fixed number of workers;
- a semaphore where multiple components share a constrained resource.

```text
             Producer A
                 |
             Producer B
                 |
                 v
        +------------------+
        | Bounded queue    |
        | Capacity: 32     |
        +------------------+
                 |
          +------+------+
          |      |      |
          v      v      v
        Worker Worker Worker
          |      |      |
          +------+------+
                 |
           Semaphore
           (if needed)
                 |
                 v
          Shared resource
```

The design now has explicit limits at more than one boundary.

## 7. Backpressure must propagate upstream

A queue may be bounded while the system as a whole remains effectively unbounded.

Consider this architecture:

```text
Network requests
       |
       v
Create one task per request
       |
       v
Each task waits on a bounded queue
       |
       v
Fixed worker pool
```

The queue has a capacity limit, but every incoming request creates a new task before submitting work.

If requests arrive faster than workers can process them, thousands of tasks may accumulate while waiting for queue capacity.

The queue is bounded. The number of waiting tasks is not.

This is a common mistake in asynchronous systems.

Backpressure must be applied before unlimited tasks or buffers are created.

Possible solutions include:

- limit concurrent request admission;
- use a bounded ingress queue;
- reject requests before spawning tasks;
- use a fixed worker pool;
- acquire capacity before allocating expensive resources;
- propagate downstream capacity signals to upstream producers.

The design should identify every place where work can accumulate.

A useful question is:

**If the final consumer stops making progress, where does the next incoming unit of work wait?**

If the answer is "in memory, with no limit," the system still has an unbounded accumulation point.

## 8. Measuring queue depth and worker capacity

Backpressure is difficult to design without observing the system.

Useful measurements include:

| Metric | What it tells you |
|---|---|
| Queue depth | How many messages are waiting |
| Queue capacity | Maximum buffered message count |
| Queue utilization | How much of the buffer is occupied |
| Enqueue wait time | How long producers wait for capacity |
| Queue residence time | How long messages wait before processing |
| Processing duration | How long workers take to handle messages |
| Active workers | How many workers are currently busy |
| Rejected messages | How much work is refused |
| Dropped messages | How much work is intentionally discarded |
| Retry count | How much additional work retries generate |
| Completion throughput | How many messages are successfully processed per unit time |

A queue-depth metric alone is not enough.

For example, a queue that stays nearly empty may indicate excellent capacity, or it may indicate that producers are being rejected before messages enter it.

Likewise, a queue that is consistently full may indicate a consumer bottleneck, an undersized worker pool, or a sudden traffic increase.

Metrics should be interpreted together.

### Queue utilization

If a queue has capacity \(C\) and currently contains \(Q\) messages, its utilization is:

\[
U = \frac{Q}{C}
\]

For example, if a queue with capacity 100 contains 75 messages:

\[
U = \frac{75}{100} = 0.75 = 75\%
\]

High utilization can indicate that the consumer is struggling to keep up. It is useful to measure how frequently the queue becomes full, not just its average occupancy.

## 9. Choosing a queue capacity

A larger queue is not automatically better.

A large queue can absorb longer bursts, but it can also retain more memory and allow messages to wait longer before processing.

A small queue exposes overload earlier, but may reject or block producers during short bursts that a slightly larger queue could absorb.

Queue capacity should be selected according to:

- expected burst size;
- average and peak arrival rates;
- consumer throughput;
- acceptable waiting time;
- message memory footprint;
- request deadlines;
- available memory;
- the consequences of rejection or loss.

### Little's Law

Queueing theory provides a useful relationship called Little's Law:

\[
L = \lambda W
\]

Where:

- \(L\) is the average number of items in a stable system;
- \(\lambda\) is the average arrival or throughput rate;
- \(W\) is the average time an item spends in the system.

For example, if a system processes an average of 200 requests per second and each request spends an average of 0.1 seconds in the system:

\[
L = 200 \times 0.1 = 20
\]

The system contains an average of 20 requests, including requests waiting and being processed, over the measurement interval.

This relationship helps reason about the relationship between concurrency, throughput, and latency.

It does not directly tell you the correct queue capacity. Averages do not describe burst distributions, tail latency, or worst-case memory consumption.

Use it as a measurement and reasoning tool, not as a substitute for load testing.

### Message count versus memory

A queue with 100 messages can have very different memory requirements depending on message size.

For example:

- 100 small integer IDs may require very little memory;
- 100 serialized documents may require several megabytes;
- 100 large image buffers may require hundreds of megabytes.

Therefore, a message-count limit is not necessarily a memory limit.

If message sizes vary significantly, consider:

- maximum message size;
- byte-based admission limits;
- storing large payloads externally and passing lightweight identifiers;
- limiting the number of simultaneously retained buffers.

The system should have a realistic upper bound on memory retained by queued work.

## 10. Avoiding retry storms

Retries are a common source of positive feedback during overload.

Consider a service that receives more requests than it can process.

1. Requests begin failing or timing out.
2. Clients retry failed requests.
3. Retry traffic increases incoming load.
4. The service becomes even more overloaded.
5. More requests fail and trigger additional retries.

The retry mechanism amplifies the original problem.

This is sometimes called a retry storm.

A safer retry policy includes:

**Bounded attempts:** stop after a defined number of attempts.

**Exponential backoff:** increase the delay between attempts.

**Jitter:** add randomness to retry delays so that many clients do not retry simultaneously.

**Deadlines:** do not keep retrying after the request's useful time window has expired.

**Idempotency:** make repeated requests safe where possible.

**Circuit breaking:** temporarily stop sending requests to a dependency that is consistently failing, allowing it time to recover.

Retries should not be the default response to every full queue. Sometimes the correct response is to reject work immediately.

## 11. Backpressure across service boundaries

Backpressure is not limited to channels inside one process.

It also matters between network services.

Imagine an API gateway forwarding requests to a payment service.

```text
Client
  |
  v
API gateway
  |
  v
Request admission
  |
  v
Bounded processing capacity
  |
  v
Payment service
```

If the payment service becomes overloaded, the gateway should not continue accepting unlimited requests and buffering them indefinitely.

It can:

- limit concurrent requests;
- reject requests with a retryable response;
- apply per-client rate limits;
- enforce deadlines;
- stop forwarding work to an unhealthy dependency;
- preserve important work in durable storage if the business requires it.

A durable message broker can absorb work across process restarts, but durability is not the same as unlimited capacity. Brokers also require retention limits, quotas, consumer monitoring, and overload policies.

Backpressure is therefore a system-wide responsibility. Every boundary should have a defined admission and failure policy.

## 12. Common mistakes

### Using an unbounded channel for convenience

An unbounded channel can hide consumer overload until memory becomes the limiting resource.

Use it only when the amount of queued work is inherently constrained by another reliable mechanism.

### Assuming a bounded queue bounds the entire system

Tasks waiting to send, buffers held upstream, and active work may still grow without limit.

Identify every accumulation point.

### Using blocking sends inside asynchronous tasks

A blocking send can occupy an executor worker thread and prevent unrelated tasks from progressing.

Use asynchronous channels when the producer is asynchronous.

### Using a semaphore as the only capacity limit

A semaphore limits permit holders, but it does not necessarily limit the number of tasks waiting to acquire permits.

Bound admission as well.

### Dropping important messages

Dropping is appropriate only when the domain explicitly allows data loss.

### Retrying indefinitely

Unlimited retries create more work during overload and can prevent recovery.

Use bounded attempts, backoff, deadlines, and idempotency.

### Increasing queue size without measuring

A larger queue may reduce immediate rejection while increasing waiting time and memory consumption.

Measure before changing capacity.

### Ignoring fairness

A priority system or semaphore acquisition policy can allow some work to wait much longer than other work.

Consider starvation and fairness when designing scheduling policies.

## 13. Choosing the right mechanism

| Requirement | Suitable mechanism |
|---|---|
| Slow a synchronous producer | Bounded synchronous channel |
| Suspend an async producer without blocking its thread | Bounded async channel |
| Refuse work immediately at capacity | Non-blocking send or admission check |
| Limit simultaneous access to a resource | Semaphore |
| Limit active worker count | Fixed worker pool |
| Discard explicitly lossy updates | Drop or replace policy |
| Preserve important work across restarts | Durable queue or message broker |
| Protect an overloaded service | Admission control, rate limits, and rejection |
| Prevent retries from amplifying overload | Retry budgets, backoff, jitter, and deadlines |

These mechanisms solve different parts of the problem. A well-designed service often combines several of them.

## Exercises

1. Add timeout behavior to send. Define what should happen when a producer cannot obtain queue capacity before its deadline.
2. Reject with a backpressure error at capacity. Ensure that the caller can distinguish a full queue from a disconnected consumer.
3. Add queue-depth metrics. Measure queue occupancy, producer wait time, processing duration, and rejected messages.
4. Compare bounded channel and semaphore. Explain what each limits, and identify how a system can still accumulate unbounded waiting tasks when using only a semaphore.
5. Test producer slowdown. Create a producer that submits work faster than a consumer can process it. Verify that the bounded queue causes the expected waiting, rejection, or dropping behavior.

## Chapter summary

Backpressure makes limited capacity visible to upstream components.

A bounded queue prevents unlimited message accumulation at that particular boundary. A semaphore limits concurrent access to a resource. A worker pool controls processing concurrency. Admission control determines whether new work is accepted at all.

These limits are complementary, not interchangeable.

The system must also define what happens when capacity is exhausted: block, reject, drop, prioritize, or retry under a controlled budget.

A reliable design measures queue depth, waiting time, throughput, worker utilization, and rejection rates. It bounds not only the queue but also the tasks, buffers, and other resources that can accumulate around it.

The central design question is:

**When a downstream component cannot keep up, how does the rest of the system respond without exhausting its resources or violating its delivery guarantees?**

The next chapter examines extensibility under Rust's constraints: how to choose between enums, generics, trait objects, features, and plugin boundaries without building an unnecessarily complicated framework.

## References

- [Rust standard library — `sync_channel`](https://doc.rust-lang.org/std/sync/mpsc/fn.sync_channel.html): Bounded synchronous channels, blocking send behavior, and zero-capacity rendezvous channels.
- [Tokio — `mpsc`](https://docs.rs/tokio/latest/tokio/sync/mpsc/index.html): Bounded asynchronous channels and producer-consumer communication.
- [Tokio — `Sender`](https://docs.rs/tokio/latest/tokio/sync/mpsc/struct.Sender.html): Asynchronous sending, non-blocking submission, capacity reservation, and channel closure.
- [Tokio — `Semaphore`](https://docs.rs/tokio/latest/tokio/sync/struct.Semaphore.html): Limiting concurrent access using permits.
- [Mor Harchol-Balter — A Little Bit of Queueing Theory](https://www.cs.cmu.edu/~harchol/Probability/chapters/chpt27.pdf): Queueing theory and Little's Law, relating average system population, throughput, and time in the system.