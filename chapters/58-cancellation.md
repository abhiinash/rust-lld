# Chapter 58

# Cancellation and Resource Lifecycle

## Learning objectives
- distinguish cooperative cancellation and process termination;
- define drop guards and cleanup;
- avoid leaking tasks and resources;
- propagate ownership through cancellation;
- test lifecycle transitions.

## The background upload

An upload task owns a file and a network stream. Dropping the task must close the stream and mark the work canceled.

```rust
struct UploadGuard;
impl Drop for UploadGuard { fn drop(&mut self) { println!("upload resources released"); } }

async fn upload(_bytes: &[u8]) {
    let _guard = UploadGuard;
    println!("upload started");
}

fn main() { let _ = upload(b"data"); }
```

A real async `Drop` cannot await cleanup. Spawn a separate close task or expose an async close method.

## Cancellation protocol

- Cooperative cancellation checks a flag or future.
- `Drop` performs synchronous cleanup.
- Async close performs I/O cleanup explicitly.
- The caller owns task joining and result delivery.

## Exercises
1. Implement a cancellation token.
2. Cancel a bounded upload loop.
3. Add synchronous `Drop` cleanup.
4. Explain why `Drop` cannot await I/O.
5. Test task shutdown and orphan detection.

## Chapter summary

Cancellation is lifecycle design. Rust ownership and `Drop` provide synchronous cleanup, while async close and task joining handle I/O and completion. The API should state when resources are released.
