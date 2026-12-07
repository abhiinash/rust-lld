# Chapter 41 

# Error Handling as an Architectural Concern

## Learning objectives

By the end of this chapter, you should be able to:

- Distinguish domain, application, infrastructure, and external errors.
- Understand why errors should be translated at architectural boundaries.
- Choose appropriately between `Option`, `Result`, and custom error enums.
- Design stable error types for internal and public APIs.
- Preserve useful error context without exposing unnecessary implementation details.
- Understand error propagation with Rust's `?` operator and error conversions.
- Decide when to return an error and when a panic is appropriate.
- Design error handling that supports retries, recovery, and meaningful diagnostics.

## 1. The service that exposes SQL errors

Imagine an application that manages customer orders.

A caller requests an order update. The application attempts to save the updated order in a database.

The database operation fails.

Perhaps:

- The database server is unavailable.
- A connection has timed out.
- A uniqueness constraint was violated.
- A transaction was rejected.
- The database driver encountered an internal error.

A poorly designed application might expose the database driver's error directly to every caller.

Consider this simplified architecture:

```text
HTTP Handler
     |
     v
Order Service
     |
     v
Database Repository
     |
     v
Database Driver
```

Suppose the repository returns a database-specific error:

```rust
fn save_order(
    id: u64,
) -> Result<(), DatabaseError>
```

The service now needs to understand `DatabaseError`.

The HTTP handler may also need to understand it. Other application components may start depending on the same database library.

This creates an architectural problem.

The application is exposing an implementation detail of its infrastructure as though it were part of the application's own vocabulary.

If the database implementation changes, those callers may need to change as well.

A better design translates infrastructure failures into stable application-level categories.

For example:

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
enum OrderError {
    Missing,
    Conflict,
    StorageUnavailable,
}
```

The application communicates what went wrong in terms that make sense to its own responsibilities.

The database adapter remains responsible for understanding the database-specific details.

This is the central principle of architectural error handling:

**Errors should communicate failures at the level of abstraction where they are being handled.**

## 2. Different architectural layers have different errors

Not all failures mean the same thing.

A useful starting point is to distinguish four categories.

### 2.1 Domain errors

Domain errors represent violations of business rules or invalid domain operations.

Examples:

- An account does not have enough funds.
- An order cannot be paid twice.
- A withdrawal amount is invalid.
- A user attempts an operation that is not permitted by the domain.
- An inventory operation would make the available quantity negative.

Consider a withdrawal:

```rust
#[derive(Debug, PartialEq, Eq)]
enum WithdrawalError {
    InvalidAmount,
    InsufficientFunds,
}

struct Account {
    balance: i64,
}

impl Account {
    fn withdraw(
        &self,
        amount: i64,
    ) -> Result<Account, WithdrawalError> {
        if amount <= 0 {
            return Err(WithdrawalError::InvalidAmount);
        }

        if amount > self.balance {
            return Err(WithdrawalError::InsufficientFunds);
        }

        Ok(Account {
            balance: self.balance - amount,
        })
    }
}
```

The function does not need a database connection.

It evaluates a domain operation and returns a domain error if the operation is invalid.

The caller can understand the failure without knowing anything about storage.

This connects directly to Chapter 40: the functional core should express decisions, including unsuccessful decisions, through explicit results.

### 2.2 Application errors

Application errors represent failures in executing a use case or coordinating multiple domain operations.

Examples:

- An order required for a workflow could not be found.
- A required application dependency is unavailable.
- An operation could not be completed because another operation failed.
- A workflow encountered a conflict that prevents completion.

The application layer may translate domain and infrastructure failures into errors meaningful to the use case.

For example, an application service might distinguish:

- `OrderNotFound`
- `OrderAlreadyPaid`
- `PaymentProviderUnavailable`
- `ConcurrentModification`

These are not necessarily all domain errors. Some describe failures in the larger workflow.

### 2.3 Infrastructure errors

Infrastructure errors originate from implementation mechanisms outside the core business rules.

Examples:

- Database connection failure.
- Filesystem permission denied.
- Network timeout.
- Serialization failure.
- Message broker unavailable.
- Operating-system resource exhaustion.

These errors are often specific to the technology being used.

A database driver might provide dozens of error variants, but the application may only need to distinguish:

- Temporary storage failure.
- Duplicate record.
- Connection failure.
- Unexpected storage failure.

The infrastructure adapter should perform that translation when appropriate.

### 2.4 External input and protocol errors

External systems introduce their own failure categories.

Examples:

- Invalid JSON.
- Malformed HTTP requests.
- Missing authentication credentials.
- Unsupported protocol versions.
- Invalid configuration values.
- A third-party API returning an unexpected response.

These failures should be interpreted at the boundary where the external representation enters the application.

For example, malformed JSON is initially a parsing error. It should not automatically become a domain error because the application has not necessarily received a valid domain command yet.

### Error categories at a glance

| Category | Example | Typical responsibility |
|---|---|---|
| Domain | Insufficient funds | Domain model |
| Application | Use case cannot complete | Application service |
| Infrastructure | Database unavailable | Adapter or infrastructure |
| External input | Malformed JSON | Input boundary |

These categories are not rigid rules about where every error type must live.

Their purpose is to preserve the distinction between different reasons an operation can fail.

A database outage and an invalid withdrawal are fundamentally different problems. Treating them as the same error makes recovery and diagnostics harder.

## 3. Translate errors at architectural boundaries

Return to the original order-saving example.

The application should not need to expose every database-specific error to its callers.

A boundary can translate the infrastructure error into a stable category.

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
enum OrderError {
    Missing,
    Conflict,
    StorageUnavailable,
}

trait OrderStore {
    fn save(
        &mut self,
        id: u64,
    ) -> Result<(), &'static str>;
}

fn save_order<S: OrderStore>(
    store: &mut S,
    id: u64,
) -> Result<(), OrderError> {
    if id == 0 {
        return Err(OrderError::Missing);
    }

    store
        .save(id)
        .map_err(|_| OrderError::StorageUnavailable)
}
```

The example demonstrates an important boundary:

- The application understands `OrderError`.
- The storage abstraction exposes a storage operation.
- The application translates a storage failure into an application-level error.

The caller does not need to know which database driver produced the original failure.

There is one important simplification in this example: the storage trait returns `&'static str`, which discards useful information. It also maps every storage failure to `StorageUnavailable`, even though a real storage adapter may need to distinguish conflicts from connectivity failures.

A production implementation should use a richer error type and translate failures according to their meaning.

### Why not expose every infrastructure error?

Imagine that the application changes its database from one implementation to another.

If database-specific errors have spread through the application, the migration may require changing:

- Domain services.
- Application services.
- HTTP handlers.
- Background workers.
- Tests.
- Public API contracts.

The infrastructure implementation has leaked across boundaries.

If the application exposes its own stable error categories, the database adapter can change while the rest of the application remains largely unaffected.

This is closely related to the dependency direction discussed in Chapters 36 and 38.

The application should define the error vocabulary it needs. Infrastructure should translate its own failures into that vocabulary.

### Translation should preserve meaning

Error mapping should not blindly convert everything into one generic failure.

For example, consider these database failures:

- Unique constraint violation.
- Connection timeout.
- Invalid SQL statement.
- Transaction serialization conflict.

They have different implications.

A unique constraint violation may represent a conflict that the caller can resolve.

A connection timeout may be temporary and potentially retryable.

An invalid SQL statement may indicate a programming or deployment defect.

Mapping all four to `StorageUnavailable` loses information that could be important for recovery and debugging.

The correct level of detail depends on the application.

The goal is to hide irrelevant implementation details while preserving information that callers genuinely need.

## 4. Choosing between Option and Result

Rust provides two important types for representing the absence of a successful value.

They solve different problems.

### 4.1 Option: a value may be absent

`Option<T>` represents either:

- `Some(value)`: a value exists.
- `None`: no value is available.

For example:

```rust
fn find_username(id: u64) -> Option<String> {
    if id == 1 {
        Some(String::from("Abhi"))
    } else {
        None
    }
}
```

The function does not claim that something failed.

It simply communicates that the requested value may not exist.

Other common uses include:

- Looking up an optional configuration value.
- Finding an element in a collection.
- Accessing a potentially missing field.
- Returning an optional parent or related object.

### 4.2 Result: an operation can succeed or fail

`Result<T, E>` represents either:

- `Ok(value)`: the operation succeeded.
- `Err(error)`: the operation failed.

For example:

```rust
fn parse_port(value: &str) -> Result<u16, std::num::ParseIntError> {
    value.parse()
}
```

Parsing can fail because the input is not a valid integer or falls outside the supported range.

The caller receives an error that describes the failure.

### 4.3 The important distinction

Consider a function that looks up a user.

If the user simply does not exist, `Option<User>` may be sufficient.

However, suppose the lookup requires a database connection.

The database might be unavailable.

Now there are two different outcomes:

1. The user does not exist.
2. The lookup could not be completed.

A suitable representation is:

```rust
fn find_user(
    id: u64,
) -> Result<Option<User>, UserLookupError>
```

This represents three possibilities:

| Result | Meaning |
|---|---|
| `Ok(Some(user))` | User was found |
| `Ok(None)` | Lookup succeeded, but user does not exist |
| `Err(error)` | Lookup itself failed |

This distinction is important.

Do not use `None` to hide an infrastructure failure. Absence and failure are not interchangeable.

### 4.4 Avoid using Result for every possible condition

Not every function needs a custom error type.

If a value is naturally optional, `Option` is often enough.

If an operation can fail for meaningful reasons, `Result` is appropriate.

If the caller needs to distinguish multiple failure categories, use a custom error enum.

Choose the representation according to the meaning of the operation, not simply because one type is more expressive.

## 5. Custom error enums create stable contracts

A custom error enum gives an application control over the failure categories it exposes.

Consider:

```rust
#[derive(Debug, PartialEq, Eq)]
enum PaymentError {
    InvalidAmount,
    InsufficientFunds,
    PaymentProviderUnavailable,
    PaymentAlreadyCompleted,
}
```

These variants describe failures in the vocabulary of the payment operation.

The implementation can change without necessarily changing the error contract.

For example, the payment provider might change from one external service to another. The application can continue exposing `PaymentProviderUnavailable` if that remains the correct abstraction.

### Why enums?

Enums are useful when the set of meaningful failure categories is known.

They make the possible outcomes explicit.

A caller can match on them:

```rust
fn handle_payment_error(error: PaymentError) {
    match error {
        PaymentError::InvalidAmount => {
            println!("The payment amount is invalid.");
        }

        PaymentError::InsufficientFunds => {
            println!("Insufficient funds.");
        }

        PaymentError::PaymentProviderUnavailable => {
            println!("Payment service is temporarily unavailable.");
        }

        PaymentError::PaymentAlreadyCompleted => {
            println!("This payment has already been completed.");
        }
    }
}
```

The compiler can help ensure that every variant is considered.

This is particularly useful for important application and domain boundaries.

### Error types are part of an API

Suppose a library exposes:

```rust
pub fn load_configuration() -> Result<Config, ConfigError>
```

The type `ConfigError` becomes part of the public API.

Callers may depend on its variants and use pattern matching.

Changing the error type or removing a variant can therefore be a breaking change.

This is why public errors should be designed deliberately.

Avoid exposing internal implementation errors unless callers genuinely need them.

Also consider whether callers need to distinguish individual failures or only broad categories. A very detailed public error enum can become difficult to evolve.

## 6. Error propagation with the question-mark operator

Rust's `?` operator provides a convenient way to propagate errors.

Consider:

```rust
use std::fs;

fn read_configuration() -> Result<String, std::io::Error> {
    let contents = fs::read_to_string("config.toml")?;

    Ok(contents)
}
```

The `?` operator performs two conceptual operations:

1. If the result is `Ok(value)`, extract the value.
2. If the result is `Err(error)`, return the error from the current function, converting it when a suitable conversion exists.

Without `?`, the same logic would require an explicit match:

```rust
use std::fs;

fn read_configuration() -> Result<String, std::io::Error> {
    let contents = match fs::read_to_string("config.toml") {
        Ok(contents) => contents,
        Err(error) => return Err(error),
    };

    Ok(contents)
}
```

The operator reduces repetitive error-handling code.

However, it does not mean that every error should be passed through unchanged.

Sometimes a boundary must translate an error into another type.

### Using From for error conversion

Rust supports automatic error conversion through the `From` trait.

For example:

```rust
use std::fmt;

#[derive(Debug)]
enum ConfigError {
    File(std::io::Error),
}

impl From<std::io::Error> for ConfigError {
    fn from(error: std::io::Error) -> Self {
        ConfigError::File(error)
    }
}

fn read_configuration() -> Result<String, ConfigError> {
    let contents = std::fs::read_to_string("config.toml")?;

    Ok(contents)
}
```

The function returns `ConfigError`, while the filesystem operation returns `std::io::Error`.

Because `ConfigError` implements `From<std::io::Error>`, the `?` operator can convert the error automatically.

This is useful when preserving the original error is appropriate.

However, automatic conversion should not replace deliberate architectural translation.

If the application needs to hide filesystem details and expose a stable category, explicitly map the error instead.

### The danger of indiscriminate propagation

Consider an HTTP application that directly returns database errors from every handler.

Using `?` everywhere may make the code concise, but it does not automatically make the architecture good.

The important question is:

**Should this caller know about this particular failure?**

If the answer is no, translate the error at the appropriate boundary.

Convenient propagation and good error design are related, but they are not the same thing.

## 7. Error context: preserving useful information

Sometimes an error category is not enough.

Suppose a configuration file cannot be parsed.

The application may know that parsing failed, but the developer also needs to know:

- Which file was being parsed?
- Which section caused the failure?
- Which field was invalid?
- What was the underlying reason?

This additional information is called error context.

Consider:

```rust
#[derive(Debug)]
struct ParseAddressError {
    reason: &'static str,
}
```

The type identifies the operation that failed and carries a reason.

A more complete error might include:

- The configuration file path.
- The field name.
- The line or position.
- The underlying parsing error.

The objective is to preserve information that helps someone understand or resolve the failure.

### Context should be actionable

Not every internal detail needs to be exposed to every caller.

Consider a database connection error.

An operator may need the original driver error, connection endpoint, and diagnostic information.

An HTTP client may only need to know that the service is temporarily unavailable.

A user may need a simple message explaining that the operation could not be completed.

These are different audiences.

A useful error-handling design distinguishes:

1. **Internal diagnostic information:** useful for developers and operators.
2. **Application error categories:** useful for application logic.
3. **External error responses:** useful to API consumers or end users.

Do not expose database credentials, connection strings, filesystem paths, SQL statements containing sensitive data, or internal stack details in public responses.

### Preserve the underlying source

Rust's standard error ecosystem supports error chaining through `std::error::Error::source()`.

An error can contain another error as its source, allowing diagnostic information to remain available while the application exposes a higher-level category.

For example, a configuration error might identify the file that failed to load while retaining the underlying filesystem error.

This is preferable to converting every failure into a string and discarding its original structure.

Libraries such as `thiserror` can reduce the boilerplate required to define error types and source relationships. Applications often use `anyhow` for convenient application-level error propagation when callers do not need to match every individual failure.

These tools solve different problems:

- `thiserror` helps define structured error types.
- `anyhow` helps propagate and enrich errors in application code.

Neither library automatically decides where architectural boundaries should translate errors.

That remains a design responsibility.

## 8. Retryable, invalid, and fatal errors

The original chapter makes an important observation: an application does not always need to expose every low-level failure category.

Sometimes a smaller set of operational categories is more useful.

For example:

```rust
#[derive(Debug)]
enum ServiceFailure {
    Invalid,
    Retryable,
    Fatal,
}
```

This is a simplified classification, but it demonstrates a useful idea.

The caller often needs to know what action is appropriate.

### Invalid

The request cannot succeed without changing its input or conditions.

Examples:

- Invalid amount.
- Unsupported operation.
- Malformed request.

Retrying the same request unchanged will not solve the problem.

### Retryable

The operation might succeed later without changing its business meaning.

Examples:

- Temporary network interruption.
- Service temporarily unavailable.
- Some transaction conflicts.

However, not every timeout is automatically safe to retry.

Suppose a payment request times out after reaching the payment provider. The provider may have completed the payment even though the application never received the response.

Blindly retrying could charge the customer twice.

Safe retries often require idempotency keys, deduplication, or checking the operation's existing status.

### Fatal

The operation cannot continue under the current execution conditions and requires intervention or a different recovery path.

Examples:

- A required resource is permanently unavailable.
- An internal invariant has been violated.
- An unrecoverable configuration or initialization failure.

The exact classification depends on the application.

A database conflict, for example, might be retryable if the application can safely reload and reevaluate the operation. It might instead require the user to resolve a conflict.

### Do not map every protocol status individually

An application that consumes an HTTP API may encounter many different status codes.

It does not necessarily need a separate internal error variant for every code.

It might only need to distinguish:

- Invalid input.
- Authentication failure.
- Retryable service failure.
- Permanent external failure.

The adapter can preserve the original status and diagnostic details for logging while exposing only the meaningful categories to the application.

This reduces coupling to the external protocol.

## 9. Panic boundaries

Rust has two major ways of dealing with unsuccessful operations:

- Return an error using `Result`.
- Panic when execution cannot or should not continue.

They are not interchangeable.

### When to return Result

Use `Result` when failure is an expected possibility that the caller should be able to handle.

Examples:

- External input parsing.
- File operations.
- Database access.
- Network requests.
- Plugin execution.
- Configuration loading.
- Business operations that can legitimately be rejected.

For example:

```rust
fn parse_age(value: &str) -> Result<u8, std::num::ParseIntError> {
    value.parse()
}
```

Invalid input is an expected possibility. It should not crash the application.

### When is panic appropriate?

A panic may be appropriate when a trusted internal assumption has been violated and continuing would indicate a programming defect or broken invariant.

For example, an internal function might rely on a condition established by an earlier validation step.

If that condition is impossible to violate through the intended API, a panic can make the programming error visible.

However, this decision requires care.

A panic should not be used simply because returning an error requires more code.

### Panic is not a substitute for external error handling

Avoid using `unwrap()` or `expect()` indiscriminately on:

- User input.
- Filesystem operations.
- Network requests.
- Database queries.
- Plugin calls.
- Other operations controlled by external conditions.

These operations can fail during normal execution.

Using `unwrap()` turns an ordinary failure into an application panic.

For example:

```rust
let contents = std::fs::read_to_string("config.toml").unwrap();
```

If the file does not exist, the application panics.

A more appropriate approach is:

```rust
let contents = std::fs::read_to_string("config.toml")?;
```

The function can propagate the failure to a caller that knows how to handle it.

### Panic boundaries in larger systems

A panic can unwind through multiple function calls.

In some environments, such as servers, plugins, or background workers, it may be desirable to contain a panic at a carefully chosen boundary so that one failing task does not bring down unrelated work.

Rust provides `std::panic::catch_unwind` for certain panic-unwinding scenarios.

However:

- It does not catch every process failure.
- It does not work as a general recovery mechanism for aborting panics.
- It does not guarantee that application state remains consistent.
- It should not replace ordinary `Result`-based error handling.

A panic boundary is a containment mechanism, not a way to make arbitrary failures harmless.

The design should also account for cleanup, resource ownership, and whether the affected component can safely continue.

## 10. Errors across the complete architecture

Let's combine the ideas.

Imagine an application that accepts an order payment.

The operation involves:

1. Receiving an external request.
2. Parsing the request.
3. Loading the order.
4. Checking whether the order can be paid.
5. Contacting a payment provider.
6. Updating the order.
7. Persisting the result.
8. Returning a response.

Each stage can fail for different reasons.

<escape>```text
                  HTTP REQUEST
                       |
                       v
               PRESENTATION LAYER
                       |
                 Parse request
                       |
             Invalid external input
                       |
                       v
               APPLICATION LAYER
                       |
                  Load order
                       |
              Storage unavailable
                       |
                       v
                  DOMAIN CORE
                       |
                Validate payment
                       |
                +------+------+
                |             |
           Invalid order    Valid order
                |             |
                v             v
             Domain       Payment provider
              error             |
                          +------+------+
                          |             |
                       Success       Failure
                          |             |
                          v             v
                       Persist      Translate error
                          |
                    +-----+-----+
                    |           |
                 Success      Failure
                    |           |
                    v           v
                 Response    Application error
```</escape>

The exact architecture varies, but the important principle remains: each boundary translates errors according to what the next component needs to understand.

For example:

| Failure | Internal meaning | Possible external response |
|---|---|---|
| Invalid request body | Parsing failure | Client error |
| Order does not exist | Application/domain failure | Not found |
| Order already paid | Domain conflict | Conflict |
| Payment provider unavailable | External service failure | Service unavailable |
| Database connection failed | Infrastructure failure | Internal service failure |

The external responses are examples, not universal mappings. An API's contract should determine the final status codes and response format.

The domain should not return HTTP status codes. HTTP belongs to the presentation boundary.

Likewise, the domain should not return SQL driver errors. Those belong to the infrastructure boundary.

Each layer should communicate using abstractions appropriate to its responsibility.

## 11. Error handling and the functional core

Chapter 40 introduced the Functional Core and Imperative Shell pattern.

Error handling fits naturally into that design.

The functional core can return errors representing invalid decisions:

```rust
fn withdraw(
    account: &Account,
    amount: i64,
) -> Result<Account, WithdrawalError>
```

The imperative shell can encounter infrastructure errors while loading or persisting the account.

These failures should remain distinct.

For example:

```text
           IMPERATIVE SHELL
                  |
             Load account
                  |
          Storage error?
                  |
                  v
            FUNCTIONAL CORE
                  |
          Validate withdrawal
                  |
          Domain error?
                  |
                  v
           IMPERATIVE SHELL
                  |
            Persist state
                  |
          Storage error?
```

This division makes error ownership clearer.

The core decides whether the operation is valid.

The shell handles whether the operation can be executed in the environment.

A successful domain decision does not guarantee successful persistence. Likewise, a failed database operation does not necessarily mean the domain operation was invalid.

Keeping these distinctions explicit makes the system easier to test and operate.

## 12. Common mistakes

### Mistake 1: Returning infrastructure errors from domain functions

A domain function should not need to expose database-driver details.

Translate infrastructure errors at the appropriate boundary.

### Mistake 2: Replacing every error with a generic string

Returning `"something went wrong"` discards information that may be essential for debugging and recovery.

Preserve structured categories and useful diagnostic context.

### Mistake 3: Treating absence as failure

`Option` represents possible absence. `Result` represents success or failure.

Do not use `None` to hide a database outage or parsing failure.

### Mistake 4: Swallowing errors

Ignoring a failed operation or converting every error into success can leave the system in an inconsistent state.

If an error is intentionally ignored, there should be a clear reason and an appropriate recovery or observability strategy.

### Mistake 5: Exposing internal details to API consumers

Database messages, filesystem paths, SQL statements, and stack traces can expose implementation details or sensitive information.

Return stable external error responses while retaining diagnostic details internally.

### Mistake 6: Retrying every failure

A retry is not automatically safe.

The application must consider whether the operation may already have succeeded, whether it is idempotent, and whether the failure is genuinely temporary.

### Mistake 7: Using panic for ordinary external failures

An unavailable database or invalid user input is not necessarily a programming defect.

Use `Result` when the caller has a meaningful opportunity to handle the failure.

### Mistake 8: Creating an unnecessarily large error hierarchy

A separate error type for every function can create more complexity than value.

Use error types that represent meaningful boundaries and responsibilities.

### Mistake 9: Losing the original error during translation

A stable application error does not require throwing away all diagnostic information.

Preserve the original source when it helps developers or operators understand the failure.

## 13. Exercises

1. **Define domain errors for withdrawals:** Design a `WithdrawalError` enum that distinguishes invalid amounts, insufficient funds, and any other meaningful business failures. Explain why these are domain errors rather than infrastructure errors.

2. **Map a database conflict to a stable application error:** Imagine a repository reports a database-specific uniqueness violation. Translate it into an application-level conflict error without exposing the database driver's type to the caller.

3. **Add context to file parsing:** Design an error type for a configuration parser that preserves the file path, identifies the invalid field, and retains the underlying parsing error.

4. **Decide where panic is appropriate:** Consider a configuration parser, a database connection, a user-input validator, and an internal function that relies on an established invariant. Explain where `Result` is appropriate and where a panic might be justified.

5. **Test all public error categories:** Design tests for a public order service. Verify that each documented error category is returned under the appropriate conditions and that infrastructure-specific details do not leak into the public contract.

6. **Choose Option or Result:** Design a user lookup function that distinguishes a missing user from a failed database query. Explain why a plain `Option<User>` is insufficient.

7. **Design retry behavior:** A payment provider times out after receiving a payment request. Explain why immediately retrying the request may be dangerous and how idempotency can help.

8. **Separate internal and external errors:** Design an API response for a database outage. Identify what the API consumer should see and what diagnostic information should remain available to operators.

## Chapter summary

Error handling is an architectural concern because failures travel across component boundaries.

Domain code should communicate business-level failures. Infrastructure adapters should translate technology-specific failures into stable application categories. Presentation layers should translate application failures into protocol-appropriate responses.

Rust provides several tools for making these outcomes explicit:

- `Option<T>` represents a potentially absent value.
- `Result<T, E>` represents success or failure.
- Custom enums represent meaningful error categories.
- `std::error::Error` supports structured error relationships and source chaining.
- `?` propagates errors and uses available conversions.
- Panics expose violated assumptions but should not replace ordinary error handling.

Good error handling preserves the information that callers need without exposing implementation details they should not depend on.

**A well-designed error tells the caller what failed, at the right level of abstraction, and gives it enough information to decide what to do next.**