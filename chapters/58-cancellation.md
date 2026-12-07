# Chapter 58

# Cancellation and Resource Lifecycle

## Learning objectives

By the end of this chapter, you should be able to:

- distinguish cooperative cancellation, future cancellation, task abortion, and process termination;
- explain what happens when an async future is dropped;
- use `Drop` guards for synchronous cleanup;
- design explicit asynchronous cleanup operations;
- propagate cancellation through owned tasks and resources;
- avoid orphaned tasks and ambiguous shutdown behavior;
- recognize cancellation-unsafe operations and partial side effects;
- test resource and task lifecycle transitions.

## 1. Cancellation is a lifecycle problem

Consider a service that uploads a large file to remote storage. The operation owns several resources:

- an open file;
- a network connection or request body;
- temporary buffers;
- upload progress information;
- possibly a remote upload session that must be finalized or abandoned.

Now suppose the caller closes the application, the user cancels the upload, or the service begins shutting down.

What should happen?

The file should be released. The network operation should stop if possible. Temporary resources should not remain allocated indefinitely. If the remote service has created an incomplete upload session, the application may need to tell it to discard that session.

These requirements are related, but they are not the same operation.

Releasing a local file handle is synchronous resource cleanup. Sending a request to abandon a remote upload is asynchronous I/O. Waiting for an upload task to finish is task coordination.

A robust design must define all three.

**Cancellation is not simply stopping execution. It is deciding how an operation relinquishes the resources and responsibilities it owns.**

## 2. Futures and cancellation

Rust's `async fn` does not immediately execute its body. Calling an async function creates a future representing work that can be polled to make progress.

```rust
async fn upload() {
    println!("upload started");
}

fn main() {
    let future = upload();

    // The future is dropped here.
}
```

This example does not print `upload started`.

The future is created and then dropped without being polled. Its body never begins executing.

This distinction matters because creating a future and running a task are different events.

A future can be:

1. Created but never polled.
2. Polled and completed.
3. Polled and suspended at an `.await` point.
4. Dropped before completion.

Dropping an incomplete future is one of the fundamental cancellation mechanisms in Rust's async model.

When a future is dropped, its owned fields are dropped as well. That means ordinary Rust destruction still applies to resources stored inside the future.

However, dropping a future does not automatically reverse operations it already performed.

For example, a future might have:

- written some bytes to a socket;
- updated a database;
- created a remote object;
- sent a message to another service.

Those effects may already exist outside the future. Dropping the future cannot magically undo them.

This is why cancellation must be considered when designing operations that interact with external systems.

## 3. Synchronous cleanup with `Drop`

Rust's ownership system gives values a clear destruction point. When an owned value is dropped, its `Drop` implementation can perform synchronous cleanup.

Consider a resource guard:

```rust
struct UploadGuard;

impl Drop for UploadGuard {
    fn drop(&mut self) {
        println!("upload resources released");
    }
}

async fn upload() {
    let _guard = UploadGuard;

    println!("upload started");

    // The operation may suspend here.
    perform_work().await;

    println!("upload completed");
}
```

When the future is dropped while suspended, its local state is destroyed. The guard is dropped too, so its synchronous cleanup runs.

The important guarantee is about Rust values and their destructors. It does not mean that every external operation is automatically cleaned up.

A guard can release a local lock, close a file handle, or update local bookkeeping. It cannot directly `await` a remote request.

### What `Drop` can and cannot do

| Operation | Appropriate for `Drop`? |
|---|---|
| Release a local resource | Yes |
| Close a file handle | Yes, through its destructor |
| Release a lock guard | Yes |
| Update local synchronous bookkeeping | Yes |
| Send a remote cleanup request | No |
| Await a network response | No |
| Wait asynchronously for another task | No |

`Drop::drop` is synchronous. It cannot be declared as an async function, and it cannot suspend while waiting for I/O.

This limitation is intentional: destruction must remain usable in ordinary synchronous Rust code.

## 4. Why asynchronous cleanup needs an explicit API

Suppose an upload service has created a remote multipart upload. Releasing the local network connection does not necessarily remove the remote upload session.

The remote service may retain incomplete data until an explicit abort request or an expiration policy handles it.

A better interface separates synchronous destruction from asynchronous shutdown:

```rust
struct UploadSession {
    id: String,
}

impl UploadSession {
    async fn finish(self) -> Result<(), UploadError> {
        // Complete the remote upload.
        Ok(())
    }

    async fn abort(self) -> Result<(), UploadError> {
        // Ask the remote service to discard the upload.
        Ok(())
    }
}
```

The consuming methods take ownership of `self`. This communicates that finishing or aborting consumes the session.

The caller must choose which lifecycle transition it intends.

In a real implementation, the methods would communicate with the remote service and return meaningful errors. The example illustrates the API boundary, not a complete upload protocol.

There is an important limitation: if the session is simply dropped, the asynchronous `abort` method is not automatically called.

A design must therefore decide what happens when explicit cleanup is not reached. Possible policies include:

- the remote service expires incomplete sessions;
- a background cleanup process discovers abandoned sessions;
- the application records unfinished sessions for later recovery;
- the caller is responsible for explicitly aborting before releasing ownership.

Do not silently assume that an async cleanup operation will run from `Drop`.

### A useful ownership rule

Use `Drop` to release resources that can be released synchronously.

Use explicit asynchronous methods when cleanup requires waiting, network communication, or coordination with other tasks.

## 5. Cooperative cancellation

Cancellation can also be a protocol between the caller and the running operation.

A cooperative cancellation design gives an operation a way to observe that its work should stop.

For example, a worker may check a cancellation condition between batches:

```rust
async fn process_batches(
    mut batches: impl Stream<Item = Batch> + Unpin,
    cancellation: CancellationToken,
) {
    loop {
        if cancellation.is_cancelled() {
            break;
        }

        let Some(batch) = batches.next().await else {
            break;
        };

        process_batch(batch).await;
    }
}
```

Here `CancellationToken` represents a cancellation signal. This example uses the API provided by the `tokio-util` ecosystem; it is not part of the Rust standard library.

The worker checks the signal between batches. Once cancellation is observed, it stops accepting more work.

But notice the limitation: if `process_batch` is already running, the worker will not check the token again until that operation returns.

This is cooperative cancellation. The operation decides where it is safe to observe and respond to the cancellation request.

A cancellation protocol should define:

- how the cancellation request is communicated;
- where the operation checks it;
- whether in-progress work is allowed to finish;
- what happens to partially processed work;
- how the caller learns that shutdown is complete.

A cancellation signal is a request, not proof that the operation has already stopped.

## 6. Cancellation and `.await` boundaries

An `.await` point is a place where an async operation may suspend and later resume.

The future stores the state necessary to continue after suspension. If that future is dropped while suspended, its stored state is destroyed.

This creates an important design question:

**What has already happened when cancellation occurs at this point?**

Consider an operation that transfers data:

```rust
async fn transfer(
    source: &mut Source,
    destination: &mut Destination,
) -> Result<(), TransferError> {
    let data = source.read_chunk().await?;

    destination.write_chunk(&data).await?;

    source.confirm_chunk().await?;

    Ok(())
}
```

Imagine cancellation after `write_chunk` succeeds but before `confirm_chunk` completes.

The destination may already contain the data, while the source may still consider that chunk unconfirmed.

If the caller retries the entire operation without understanding this state, the destination could receive duplicate data.

The problem is not that Rust failed to clean up a future. The problem is that the external operation crossed a side-effect boundary before cancellation.

This is the foundation of **cancellation safety**.

An operation is cancellation-safe when dropping it at its documented cancellation points does not leave the surrounding system in an invalid or unexpectedly inconsistent state.

Cancellation safety is not a universal property of every async function. It depends on the operation's contract and the state it changes.

### Techniques for safer operations

**1. Make operations idempotent**

An idempotent operation can be repeated without changing the final result beyond the first successful application.

For example, setting a record's status to `Completed` is often easier to retry safely than incrementing a counter without a unique operation identifier.

**2. Use operation identifiers**

A client can attach a stable identifier to a request. The server can recognize retries of the same logical operation rather than treating them as new work.

**3. Define transaction boundaries**

Where a database supports transactions, group related changes so that the system can commit or roll back according to a defined policy.

**4. Record progress explicitly**

For long-running work, persist checkpoints so that recovery can determine which steps have completed.

**5. Document cancellation guarantees**

A function's contract should state whether cancellation is safe, whether partial effects are possible, and whether callers may retry.

Do not assume that dropping a future means the operation had no effect.

## 7. Cancellation inside selection and timeout operations

Async applications often wait for whichever of several events happens first.

For example, an application might wait for either a response or a cancellation signal. A timeout may similarly stop waiting after a deadline.

Many async runtimes provide selection macros or combinators for this purpose. In Tokio, `tokio::select!` polls multiple branches and proceeds with a branch that becomes ready.

The losing branch futures are dropped when the selection completes.

That behavior is useful, but it means that the losing operation must be safe to cancel.

For example, selecting between a cancellation signal and a network write can be dangerous if the write operation has already performed a partial side effect.

Before placing an operation inside a selection or timeout, ask:

- Can the future be dropped safely?
- Can the operation have made partial progress?
- Is the operation safe to retry?
- Does another component need to know that it was cancelled?
- Is a partially completed external operation recoverable?

Timeouts are not rollback mechanisms. They limit how long the caller waits; they do not guarantee that the remote system stopped processing the request.

## 8. Task ownership and orphaned work

A common async design mistake is starting tasks without defining who owns their lifecycle.

Consider a service that spawns background workers. If the service shuts down while those workers continue running, the application may have tasks that outlive the component responsible for them.

These are often described as orphaned tasks.

A well-designed task architecture defines:

- who starts a task;
- who retains its join handle;
- who requests cancellation;
- who waits for completion;
- how task failures are reported;
- what happens when a task refuses or fails to shut down.

A task handle is not merely a way to start work. It is part of the lifecycle contract.

For example, Tokio provides a `JoinHandle` for spawned tasks. Its `abort` method requests task abortion, and awaiting the handle allows the caller to observe the task's termination result.

The exact behavior and guarantees depend on the runtime. Do not assume that every executor has the same task-abortion semantics.

### Cancellation versus task abortion

These terms should not be treated as interchangeable.

- **Cooperative cancellation:** the task receives a signal and decides how to stop.
- **Future cancellation:** an incomplete future is dropped.
- **Task abortion:** a runtime-specific mechanism requests that a spawned task stop.
- **Process termination:** the operating system terminates the process. Normal application-level cleanup may not run.

Cooperative cancellation is usually preferable when the operation needs to finish a transaction, release a logical lease, or perform an explicit shutdown protocol.

Task abortion can be useful as a final enforcement mechanism, but it should not be treated as a substitute for graceful cleanup.

## 9. Graceful shutdown

A server cannot assume that it will run forever. It may need to stop because of deployment, configuration changes, operator intervention, or a fatal internal condition.

A graceful shutdown protocol gives the application a defined sequence:

1. Stop accepting new work.
2. Notify active workers that shutdown has begun.
3. Allow in-progress operations to finish or reach a safe cancellation point.
4. Perform required asynchronous cleanup.
5. Join the workers and collect their results.
6. Release remaining synchronous resources.
7. Exit.

A deadline is often necessary. A worker that never finishes should not block shutdown forever.

A practical policy can allow a grace period and then apply a stronger cancellation or abortion mechanism.

The important point is that the application must define what happens when the deadline expires. Does it abandon the work? Persist a checkpoint? Leave a remote operation for later recovery? Force task termination?

Those are domain decisions, not details that the async runtime can decide correctly for every application.

### A lifecycle sketch

```text
Running
   |
   v
Shutdown requested
   |
   v
Stop accepting new work
   |
   v
Signal active tasks
   |
   v
Wait for graceful completion
   |
   +---- completed ----> Release resources ----> Stopped
   |
   +---- deadline -----> Apply forced policy
                              |
                              v
                       Observe task results
                              |
                              v
                       Release remaining resources
                              |
                              v
                            Stopped
```

A shutdown protocol should be explicit about which resources are guaranteed to be released and which external operations may require later recovery.

## 10. Resource lifecycle and ownership

Rust's ownership model is particularly useful for cancellation because resources have identifiable owners.

A component that owns a file handle is responsible for its release. A task that owns a temporary buffer releases it when the task's future is destroyed. A service that owns worker handles is responsible for coordinating their shutdown.

This suggests a practical design principle:

**Make resource ownership follow task and component responsibility.**

Avoid designs in which a resource is shared widely but nobody clearly owns its final lifecycle transition.

For shared resources, use explicit coordination. For example, a connection pool may need to stop issuing new connections, wait for active leases, and then close its connections.

The pool's shutdown API should define what happens to active users. Merely dropping one `Arc` does not prove that the resource is no longer in use.

This connects cancellation to earlier chapters:

- Ownership-driven architecture defines who is responsible for a resource.
- Shared ownership defines how multiple components retain access.
- `Send` and `Sync` describe which values can cross thread boundaries safely.
- Async traits define interfaces for asynchronous operations.
- Cancellation defines what happens when those operations do not reach normal completion.

## 11. Testing cancellation and shutdown

Lifecycle behavior should be tested deliberately. A function passing its success-path tests does not prove that it behaves correctly when cancelled.

Useful tests include:

**Drop before polling**

Create a future, drop it without polling, and verify that its body did not execute.

**Drop after suspension**

Use a controlled async operation that suspends at a known point. Drop the future and verify that its synchronous guards are released.

**Cancellation during partial work**

Arrange for an operation to complete one external step and then suspend. Cancel it and verify that the system can recover or safely retry.

**Graceful shutdown**

Start multiple workers, request shutdown, and verify that the caller waits for their completion.

**Deadline expiration**

Use a worker that does not cooperate with cancellation. Verify that the shutdown policy handles the deadline rather than waiting forever.

**Orphan detection**

Track spawned task handles and verify that the owning component accounts for all tasks during shutdown.

Prefer deterministic tests using controlled signals, barriers, or fake adapters over tests that depend on arbitrary sleeps.

A useful test should establish exactly where cancellation occurs and what state the system is expected to have afterward.

## 12. Common mistakes

### Assuming `Drop` can perform asynchronous cleanup

It cannot await a network request or wait for another task. Use an explicit async shutdown or close method.

### Assuming dropping a future reverses side effects

It does not undo database writes, messages already sent, or bytes already transferred.

### Treating cancellation as immediate

A cooperative cancellation signal may not be observed until the operation reaches a cancellation check.

### Spawning tasks without retaining their handles

This makes it difficult to coordinate shutdown, observe failures, or account for outstanding work.

### Assuming a timeout stops remote processing

A timeout limits the caller's wait. The remote system may continue processing unless the protocol provides a separate cancellation mechanism.

### Using task abortion as normal cleanup

Abortion can prevent an operation from completing its intended cleanup protocol. Prefer cooperative shutdown when resource or domain consistency requires it.

### Ignoring cancellation points

Every `.await` in an operation that can be cancelled deserves consideration. Ask what state has changed before suspension and whether that state remains valid if the future is dropped.

## 13. When to use each approach

| Requirement | Suitable approach |
|---|---|
| Release a local resource | RAII and `Drop` |
| Stop work cooperatively | Cancellation signal or token |
| Perform remote cleanup | Explicit async close or abort method |
| Wait for background work | Retained task handles and joining |
| Stop a service cleanly | Graceful shutdown protocol |
| Enforce a shutdown deadline | Timeout followed by an explicit escalation policy |
| Recover after partial side effects | Idempotency, checkpoints, transactions, or compensation |

These techniques are complementary. A cancellation token does not replace `Drop`, and `Drop` does not replace task joining. A robust system often needs all of them.

## Exercises

1. Implement a cancellation token and use it to stop a bounded upload loop.
2. Add a synchronous `Drop` guard to an upload operation. Verify that it runs when the future is dropped after suspension.
3. Design an explicit asynchronous `close` or `abort` method for a resource that requires remote cleanup.
4. Explain why `Drop` cannot await I/O, and identify which cleanup responsibilities belong in `Drop` versus an async method.
5. Design and test a task shutdown protocol. Verify that workers terminate, task results are observed, and no owned task is left unaccounted for.

## Chapter summary

Cancellation is a resource and lifecycle design problem.

Rust futures can be dropped before completion, and their owned state is destroyed through normal ownership and `Drop` behavior. This provides reliable synchronous cleanup, but it cannot reverse external side effects or perform asynchronous I/O.

Cooperative cancellation lets an operation stop at deliberate points. Explicit async cleanup handles resources that require communication or waiting. Task handles and joining establish responsibility for background work, while graceful shutdown coordinates the lifecycle of an entire service.

A reliable cancellation design answers four questions:

1. Who owns the operation and its resources?
2. At which points can cancellation occur?
3. What state and external effects may already exist?
4. Who is responsible for confirming that cleanup and task termination are complete?

The next chapter examines the other side of controlling concurrent work: **Backpressure and Bounded Communication**. Cancellation defines how work stops; backpressure defines how a system prevents incoming work from exceeding its capacity.

## References

- [The Rust Reference — Destructors](https://doc.rust-lang.org/reference/destructors.html): Rust destruction rules and the role of `Drop`.
- [The Rust Book — Drop](https://doc.rust-lang.org/book/ch15-03-drop.html): Ownership-based cleanup and destructor behavior.
- [The Rust Async Book](https://rust-lang.github.io/async-book/): Futures, task execution, and async programming concepts.
- [Tokio — Cancellation](https://tokio.rs/tokio/topics/shutdown): Practical cancellation and graceful shutdown patterns in Tokio applications.
- [Tokio — `JoinHandle`](https://docs.rs/tokio/latest/tokio/task/struct.JoinHandle.html): Joining spawned tasks and understanding task abortion.
- [tokio-util — `CancellationToken`](https://docs.rs/tokio-util/latest/tokio_util/sync/struct.CancellationToken.html): A cancellation signalling primitive for Tokio-based applications.