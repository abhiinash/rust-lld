# Chapter 41

# Error Handling as an Architectural Concern

## Learning objectives
- distinguish domain, infrastructure, and external errors;
- map errors at boundaries;
- choose `Option`, `Result`, and custom enums;
- avoid leaking every implementation error;
- preserve actionable context.

## The service that exposes SQL errors

A domain function returns database driver details, forcing callers to know infrastructure. A boundary should translate failures into stable categories.

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
enum OrderError { Missing, Conflict, StorageUnavailable }

trait OrderStore { fn save(&mut self, id: u64) -> Result<(), &'static str>; }

fn save_order<S: OrderStore>(store: &mut S, id: u64) -> Result<(), OrderError> {
    if id == 0 { return Err(OrderError::Missing); }
    store.save(id).map_err(|_| OrderError::StorageUnavailable)
}
```

## Error context

Use `std::error::Error` and an error enum for public APIs. Add context only where callers can act on it:

```rust
#[derive(Debug)]
struct ParseAddressError { reason: &'static str }
```

Do not map every HTTP status code if the application needs only retryable, invalid, or fatal categories.

## Panic boundaries

Panic for invariant violations in trusted internal code. Return `Result` for external input, I/O, plugins, and network operations.

## Exercises
1. Define domain errors for withdrawals.
2. Map a database conflict to a stable application error.
3. Add context to file parsing.
4. Decide where panic is appropriate.
5. Test all public error categories.

## Chapter summary

Error handling is architecture because failures cross boundaries. Domain code exposes stable decisions; adapters translate infrastructure failures. `Option`, `Result`, and custom enums make expected states visible.
