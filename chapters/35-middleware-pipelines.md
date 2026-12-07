# Chapter 35

# Middleware and Pipelines

## Learning objectives

By the end of this chapter, you should be able to:

- compose ordered request-processing stages;
- understand the relationship between middleware, handlers, and pipelines;
- implement context, next, response, and error phases;
- choose between closures, traits, and nested functions;
- control short-circuiting and error propagation;
- preserve cancellation and resource cleanup;
- understand synchronous and asynchronous middleware;
- distinguish middleware from Chain of Responsibility;
- design pipelines whose execution order is explicit and testable.

---

## 1. The problem: every request needs more than business logic

Imagine an HTTP application that handles requests such as:

```text
GET /orders
POST /orders
GET /customers
POST /payments
```

The actual endpoint handler might only need to retrieve orders or create a payment.

However, requests often require additional operations:

- logging;
- authentication;
- authorization;
- rate limiting;
- request validation;
- tracing;
- response compression;
- error conversion;
- timing and metrics.

A naive implementation might repeat these operations inside every handler:

```rust
fn get_orders(request: Request) -> Response {
    println!("Incoming request");

    // Authenticate request.
    // Check permissions.
    // Record metrics.
    // Execute business logic.

    Response { status: 200 }
}

fn create_order(request: Request) -> Response {
    println!("Incoming request");

    // Authenticate request.
    // Check permissions.
    // Record metrics.
    // Execute business logic.

    Response { status: 201 }
}
```

This creates duplication.

Worse, different handlers may implement the same concern inconsistently. One handler might check authorization correctly, while another accidentally omits it.

These concerns are not necessarily part of the endpoint's business responsibility. They apply to the request-processing process itself.

Middleware provides a way to compose these operations around the main handler.

Instead of making every endpoint implement logging, authentication, and timing, the application places those responsibilities into an ordered pipeline.

```text
Incoming Request
       |
       v
   Logging
       |
       v
 Authentication
       |
       v
 Rate Limiting
       |
       v
 Authorization
       |
       v
 Endpoint Handler
       |
       v
Outgoing Response
```

Each stage can inspect or modify the request, reject it, or pass it to the next stage.

A middleware stage can also perform work after the next stage has completed.

This is what makes middleware particularly useful for cross-cutting behavior.

---

## 2. What is middleware?

Middleware is a component that sits between an incoming request and the operation that ultimately handles it.

It can perform work:

1. before passing the request onward;
2. while controlling whether the next stage executes;
3. after receiving the downstream response;
4. when an error occurs.

Consider logging middleware.

Before forwarding the request, it records that a request arrived.

After the handler returns, it can record the response status.

```text
Request
   |
   v
Logging: before
   |
   v
Authentication
   |
   v
Endpoint Handler
   |
   v
Authentication: return
   |
   v
Logging: after
   |
   v
Response
```

The execution order resembles nested function calls.

If middleware is composed as:

```text
Logging(
    Authentication(
        RateLimit(
            Handler
        )
    )
)
```

the request travels inward:

```text
Logging -> Authentication -> RateLimit -> Handler
```

The response travels outward:

```text
Handler -> RateLimit -> Authentication -> Logging
```

This is often called onion-style execution.

It is important because middleware is not always just a sequence of operations that execute once and disappear. A stage can wrap the execution of everything downstream.

---

## 3. A basic middleware interface in Rust

Let's begin with a small HTTP-like model.

```rust
#[derive(Debug, Clone)]
struct Request {
    path: String,
}

#[derive(Debug)]
struct Response {
    status: u16,
}
```

A middleware component needs access to the request and a way to invoke the next stage.

We can represent that relationship using a trait:

```rust
trait Middleware {
    fn handle(
        &self,
        request: Request,
        next: &dyn Fn(Request) -> Response,
    ) -> Response;
}
```

The `next` function represents the remaining pipeline.

A logging middleware can implement the interface:

```rust
struct Logging;

impl Middleware for Logging {
    fn handle(
        &self,
        request: Request,
        next: &dyn Fn(Request) -> Response,
    ) -> Response {
        println!("Incoming request: {}", request.path);

        let response = next(request);

        println!("Response generated");

        response
    }
}
```

The important line is:

```rust
let response = next(request);
```

The middleware passes the request to the next stage and receives the downstream response.

It can then perform post-processing before returning that response.

A simple invocation looks like this:

```rust
fn main() {
    let logging = Logging;

    let response = logging.handle(
        Request {
            path: "/orders".to_owned(),
        },
        &|request| {
            println!("Handling {}", request.path);

            Response { status: 200 }
        },
    );

    assert_eq!(response.status, 200);
}
```

This retains the central structure of the original chapter.

### 3.1 Understanding `next`

The `next` function is not necessarily the final endpoint handler.

It represents everything that follows the current middleware.

For example, logging middleware might wrap authentication, rate limiting, and the endpoint handler.

The logging middleware does not need to know how many stages exist downstream.

It only needs to invoke `next` when it wants processing to continue.

This is an important form of decoupling.

### 3.2 Middleware can stop processing

Authentication middleware may reject a request without invoking `next`.

```rust
struct Authentication;

impl Middleware for Authentication {
    fn handle(
        &self,
        request: Request,
        next: &dyn Fn(Request) -> Response,
    ) -> Response {
        let authenticated = false;

        if !authenticated {
            return Response { status: 401 };
        }

        next(request)
    }
}
```

The endpoint handler never runs when authentication fails.

This is called short-circuiting.

It is one of the defining capabilities of middleware: a stage can prevent downstream execution.

The example uses a fixed authentication result for illustration. A real implementation would inspect credentials and validate them through an authentication service.

---

## 4. Middleware needs explicit outcomes

The original example uses a response containing only a status code.

That is sufficient for demonstrating the call structure, but a larger pipeline needs more expressive outcomes.

A stage may:

- continue processing;
- produce a response immediately;
- fail with an error.

One possible representation is:

```rust
enum PipelineResult<T> {
    Continue(T),
    Stop,
    Failed(&'static str),
}
```

These variants describe different control-flow decisions.

**Continue**

The stage allows the pipeline to proceed.

**Stop**

The stage intentionally terminates processing without treating the result as an internal failure.

For example, authentication may produce an unauthorized response.

**Failed**

The stage encountered an error that should be handled by the pipeline's error policy.

However, the enum alone does not explain what happens after a failure.

A real pipeline needs to decide whether errors are returned immediately, transformed into responses, logged, retried, or handled by an outer layer.

### 4.1 Prefer typed errors

Instead of using a static string, a real application should usually define an error type.

```rust
#[derive(Debug)]
enum PipelineError {
    AuthenticationFailed,
    RateLimitExceeded,
    InvalidRequest,
    Internal(String),
}
```

The pipeline can then use:

```rust
Result<Response, PipelineError>
```

This separates successful responses from processing failures.

It also makes error handling more explicit.

A response with status `401` is not necessarily an internal execution error. It is often a normal application outcome.

A database connection failure, on the other hand, may be represented as an internal error.

Do not mix all possible outcomes into a single status code or an unstructured string.

### 4.2 A more expressive request-processing interface

The earlier trait can be expanded:

```rust
trait Middleware {
    fn handle(
        &self,
        request: Request,
        next: &mut dyn FnMut(
            Request
        ) -> Result<Response, PipelineError>,
    ) -> Result<Response, PipelineError>;
}
```

Now middleware can return an error and downstream errors can propagate through the pipeline.

`FnMut` is used because the callback is passed as a mutable callable trait object.

A middleware can invoke it through a mutable reference.

This interface still has an important convention: each middleware stage should normally invoke `next` no more than once.

Because `FnMut` can be called multiple times, the type does not enforce that convention.

A middleware that invokes `next` twice may execute the endpoint twice, which can be disastrous for operations such as creating an order or charging a payment.

If the design requires exactly one downstream invocation, that requirement should be enforced by the surrounding composition API or documented and tested as a pipeline invariant.

---

## 5. Before and after processing

Middleware becomes particularly powerful when it can perform operations on both sides of the downstream call.

Consider timing middleware.

It wants to:

1. record the start time;
2. execute the remaining pipeline;
3. measure the elapsed duration;
4. return the response.

```rust
use std::time::Instant;

struct Timing;

impl Middleware for Timing {
    fn handle(
        &self,
        request: Request,
        next: &dyn Fn(Request) -> Response,
    ) -> Response {
        let start = Instant::now();

        let response = next(request);

        let elapsed = start.elapsed();

        println!("Request took: {:?}", elapsed);

        response
    }
}
```

The middleware does not need to modify the endpoint handler.

It wraps the execution and observes the result.

### 5.1 Error-aware timing

If the downstream operation returns a `Result`, timing can observe both success and failure:

```rust
struct Timing;

impl Middleware for Timing {
    fn handle(
        &self,
        request: Request,
        next: &mut dyn FnMut(
            Request
        ) -> Result<Response, PipelineError>,
    ) -> Result<Response, PipelineError> {
        let start = Instant::now();

        let result = next(request);

        println!("Elapsed: {:?}", start.elapsed());

        result
    }
}
```

The middleware records timing regardless of whether the downstream stage succeeds or returns an error.

This is useful for:

- request-duration metrics;
- tracing;
- logging;
- resource accounting;
- performance monitoring.

### 5.2 Error handling as a pipeline phase

An outer middleware can inspect downstream errors:

```rust
struct ErrorLogging;

impl Middleware for ErrorLogging {
    fn handle(
        &self,
        request: Request,
        next: &mut dyn FnMut(
            Request
        ) -> Result<Response, PipelineError>,
    ) -> Result<Response, PipelineError> {
        match next(request) {
            Ok(response) => Ok(response),

            Err(error) => {
                eprintln!("Request failed: {:?}", error);
                Err(error)
            }
        }
    }
}
```

The middleware logs the failure and propagates it.

It does not silently convert every failure into success.

A separate error-boundary middleware might translate known application errors into HTTP responses.

The important design principle is to make error handling explicit and avoid losing information as errors move through the pipeline.

---

## 6. Composing middleware

Defining individual middleware components is only half the problem.

The application also needs to compose them in the intended order.

For example:

```text
Logging
   |
   v
Authentication
   |
   v
Rate Limiting
   |
   v
Endpoint Handler
```

The order matters.

Consider placing rate limiting before authentication.

An unauthenticated request consumes rate-limit capacity before its identity is established.

That might be intentional if the application wants to limit requests by IP address.

Alternatively, placing it after authentication may allow per-user rate limits.

Similarly, error-handling middleware often needs to wrap downstream stages so that it can observe their failures.

Middleware ordering is part of application behavior.

### 6.1 Explicit composition

The original chapter uses nested function calls:

```rust
fn pipeline(request: Request) -> Response {
    let logging = Logging;

    logging.handle(request, &|request| {
        println!("handling {}", request.path);

        Response { status: 200 }
    })
}
```

This makes the relationship visible.

The logging middleware wraps the endpoint handler.

A larger composition can nest more stages:

```text
Logging(
    Authentication(
        RateLimit(
            Handler
        )
    )
)
```

The nesting makes execution order explicit, although deeply nested code can become difficult to read.

### 6.2 Why not hide middleware in global registrations?

A pipeline should have a visible composition point.

If middleware is registered through hidden global state, developers may not know which stages execute for a request.

That makes it harder to answer:

- Is authentication applied?
- Does logging wrap error handling?
- Is rate limiting before or after authorization?
- Which stages execute for this endpoint?

Explicit composition makes these decisions reviewable.

This is closely related to the composition root discussed in Chapter 31.

The composition root should construct the pipeline and provide its dependencies.

---

## 7. Choosing closures, traits, or nested functions

Rust provides several ways to represent middleware.

The best choice depends on the complexity and flexibility required.

### 7.1 Closures

A closure can represent a small processing stage.

For example:

```rust
let logging = |request: Request,
               next: &dyn Fn(Request) -> Response| {
    println!("{}", request.path);
    next(request)
};
```

Closures are convenient when the middleware is small and does not need a named type.

They can also capture configuration or dependencies.

For example, a closure could capture a logger or a rate-limit configuration.

However, complex closures can become difficult to understand when they contain significant state or several responsibilities.

### 7.2 Traits

A trait is useful when middleware has a meaningful identity or requires a reusable implementation.

```rust
trait Middleware {
    fn handle(
        &self,
        request: Request,
        next: &dyn Fn(Request) -> Response,
    ) -> Response;
}
```

Individual middleware types can implement the trait.

Advantages include:

- explicit contracts;
- separate implementation types;
- easier unit testing;
- clear dependency ownership;
- the ability to store different implementations behind trait objects.

Traits are especially useful when middleware becomes a first-class component of the application.

### 7.3 Nested functions

A small pipeline can be composed with ordinary functions.

This is often the simplest choice when there are only a few stages and no need for a general middleware framework.

Do not create a complex abstraction merely because a pipeline contains more than one function.

### 7.4 Comparison

| Approach | Best suited for | Trade-off |
|---|---|---|
| Closures | Small, configurable stages | Can become difficult to read |
| Traits | Reusable middleware components | More types and interfaces |
| Nested functions | Small explicit pipelines | Deep nesting can become cumbersome |
| Generic composition | Compile-time-known pipelines | Can increase type complexity |
| Trait-object composition | Runtime-selected middleware | Dynamic dispatch and object-safety constraints |

A practical system can combine these approaches.

For example, named traits can represent major middleware components, while closures provide small request-specific hooks.

---

## 8. Request context and shared information

Middleware often needs to attach information to a request.

Examples include:

- authenticated user identity;
- request ID;
- tracing information;
- locale;
- authorization claims;
- rate-limit information.

A basic request can carry this information explicitly:

```rust
struct RequestContext {
    request_id: String,
    user_id: Option<u64>,
}

struct Request {
    path: String,
    context: RequestContext,
}
```

Authentication middleware might populate `user_id` after successfully validating credentials.

The endpoint handler can then use that information.

This is preferable to storing request-specific information in global mutable variables.

### 8.1 Context should not become a dumping ground

A request context can become a large object containing every value that any middleware might need.

That weakens the boundary.

For example, putting database connections, application configuration, user permissions, caches, and unrelated services into one global request context makes dependencies difficult to understand.

Keep request metadata separate from application services.

A useful distinction is:

- **Request context:** information associated with one request.
- **Application dependencies:** services shared across requests.
- **Domain data:** information owned by the application's business model.

A middleware should receive only the information it actually needs.

### 8.2 Ownership choices

If request data is passed by value, ownership moves through the pipeline.

If several stages need to inspect the same data, the design can use references or shared ownership where appropriate.

For example, immutable configuration may be shared through `Arc`.

Mutable request-specific state should have a clear owner.

Do not introduce `Arc<Mutex<_>>` everywhere simply because multiple middleware stages need access to a value. First determine whether the pipeline can pass that value through ordinary ownership and borrowing.

---

## 9. Middleware and resource cleanup

Middleware sometimes acquires resources before invoking the next stage.

Examples include:

- opening a tracing span;
- acquiring a concurrency permit;
- starting a transaction;
- acquiring a temporary lock;
- reserving a resource.

These resources must be released even when downstream processing fails.

Rust's ownership and `Drop` mechanism can help.

Consider a simple guard:

```rust
struct RequestGuard;

impl RequestGuard {
    fn new() -> Self {
        println!("Resource acquired");
        Self
    }
}

impl Drop for RequestGuard {
    fn drop(&mut self) {
        println!("Resource released");
    }
}
```

Middleware can create the guard before calling `next`:

```rust
struct ResourceMiddleware;

impl Middleware for ResourceMiddleware {
    fn handle(
        &self,
        request: Request,
        next: &dyn Fn(Request) -> Response,
    ) -> Response {
        let _guard = RequestGuard::new();

        next(request)
    }
}
```

When the middleware returns, `_guard` is dropped.

The same cleanup occurs when the function exits early through ordinary control flow or unwinding.

This is an example of RAII: resource acquisition is tied to object lifetime, and cleanup happens when ownership ends.

### 9.1 `Drop` cannot report cleanup failure

A destructor cannot return a `Result`.

If cleanup can fail and the application needs to observe that failure, an explicit operation may be necessary.

For example, a database transaction may need an explicit commit operation.

If the transaction is not committed, dropping it may trigger rollback, but the application should not assume that all cleanup operations can be represented by `Drop`.

The distinction is:

- use `Drop` for reliable resource-release behavior;
- use explicit methods for operations whose success or failure must be observed.

### 9.2 Avoid holding resources longer than necessary

Middleware can accidentally hold a lock or transaction while executing the entire downstream pipeline.

That may create unnecessary contention.

For example, acquiring a global mutex before calling `next` means every operation downstream executes while the lock is held.

Keep resource scopes as small as the required semantics allow.

A resource should wrap downstream processing only when its lifetime genuinely needs to cover that processing.

---

## 10. Cancellation and asynchronous middleware

Synchronous middleware usually executes in a normal function call stack.

Asynchronous middleware introduces additional lifecycle concerns.

An asynchronous request may be cancelled because:

- the client disconnects;
- a timeout expires;
- the server shuts down;
- the task is aborted;
- a downstream operation is no longer needed.

When an async task is cancelled, its future may be dropped.

That means resource cleanup and cancellation behavior must be considered explicitly.

### 10.1 Why asynchronous middleware is different

Consider a request that performs:

```text
Request
   |
   v
Authentication
   |
   v
Database Query
   |
   v
External API Call
   |
   v
Response
```

The database query and external API call may each involve waiting.

The task may be suspended while waiting for either operation.

A middleware stage must not assume that execution proceeds uninterrupted from the beginning to the end.

### 10.2 Resource lifetime in async code

Rust's ownership model still applies to asynchronous code.

Values owned by a future remain part of that future's state while it is suspended.

If the future is dropped, its owned values are dropped as well.

This makes RAII useful for cleanup, but it does not guarantee that every external operation can be cancelled immediately.

For example, dropping a future that is waiting on an external system does not necessarily undo an operation that the external system has already accepted.

A payment request might already have reached the payment provider even if the local request task is cancelled.

This is why cancellation, idempotency, and external side effects must be considered together.

### 10.3 Async middleware requires an async contract

The synchronous trait from earlier:

```rust
trait Middleware {
    fn handle(
        &self,
        request: Request,
        next: &dyn Fn(Request) -> Response,
    ) -> Response;
}
```

cannot simply be changed to return an asynchronous result without considering the type of the returned future.

A simplified asynchronous interface might look conceptually like:

```rust
trait AsyncMiddleware {
    async fn handle(
        &self,
        request: Request,
    ) -> Result<Response, PipelineError>;
}
```

However, this does not itself provide a `next` callback or compose multiple middleware stages.

A complete asynchronous middleware design must define:

- how the next stage is represented;
- how futures are returned;
- whether middleware must be `Send`;
- how cancellation propagates;
- how errors move through the pipeline;
- how request-scoped resources are cleaned up.

Depending on the Rust version and framework, async traits may use native async functions in traits, boxed futures, or framework-specific abstractions.

The important point is that asynchronous composition requires an asynchronous contract. A synchronous callback model is not sufficient.

---

## 11. Middleware versus Chain of Responsibility

Middleware and Chain of Responsibility are closely related.

Both involve passing a request through a sequence of components.

However, their common design goals differ.

### Chain of Responsibility

Chain of Responsibility focuses on passing a request through handlers until one handles it, rejects it, or passes it onward.

For example:

```text
Request
   |
   v
Handler A
   |
   v
Handler B
   |
   v
Handler C
```

A handler may decide that it can process the request or that another handler should receive it.

The pattern is useful when the request may be handled by one of several possible components.

This was covered in Chapter 20.

### Middleware

Middleware generally wraps a downstream operation.

A stage may perform work before and after the next stage.

For example:

```text
Logging: before
    |
    v
Authentication: before
    |
    v
Endpoint
    |
    v
Authentication: after
    |
    v
Logging: after
```

The purpose is often to apply cross-cutting behavior consistently around request processing.

### Comparison

| Concern | Chain of Responsibility | Middleware |
|---|---|---|
| Primary purpose | Pass responsibility through handlers | Wrap request processing with stages |
| Typical behavior | Handle, reject, or forward | Before, forward, after, or short-circuit |
| Execution model | Often forward-oriented | Commonly nested and return-oriented |
| Common use | Validation chains, approval workflows | Logging, authentication, tracing, HTTP pipelines |
| Ordering | Depends on handler chain | Usually explicitly configured |
| Post-processing | Possible, but not the central emphasis | A central use case |

The distinction is about emphasis, not a strict technical boundary.

A middleware pipeline can be implemented using a Chain of Responsibility-like structure.

Likewise, a chain of handlers can perform pre- and post-processing.

The important question is what responsibility the composition is intended to express.

---

## 12. Pipeline composition and failure behavior

A pipeline is not merely a list of functions.

It is an ordered execution structure with rules about:

- when a stage runs;
- whether it can stop processing;
- what happens when it fails;
- whether downstream work has already started;
- how responses and errors are propagated.

Consider:

```text
Logging
   |
   v
Authentication
   |
   v
Authorization
   |
   v
Rate Limiting
   |
   v
Handler
```

Suppose authentication fails.

The pipeline should stop before authorization and the endpoint handler.

Suppose the handler returns an internal error.

The outer logging middleware may still observe that failure.

Suppose rate limiting rejects the request.

The endpoint should not execute.

These are distinct execution paths.

A well-designed pipeline makes them predictable.

### 12.1 Error propagation

If a stage returns:

```rust
Err(PipelineError::Internal(
    "database unavailable".to_owned()
))
```

the outer stages should have a defined policy.

Possible policies include:

- propagate the error to the server boundary;
- log and propagate;
- convert known errors into HTTP responses;
- attach tracing information;
- perform cleanup and then return the error.

Do not let every middleware independently convert errors into generic responses. Doing so can erase useful information and make error behavior inconsistent.

### 12.2 Retry middleware requires caution

A retry middleware might call the downstream operation more than once.

This is only safe when the operation can be repeated without causing unintended effects.

For example, retrying a read-only request may be reasonable.

Retrying a payment operation without an idempotency mechanism can charge a customer more than once.

Before implementing retries, consider:

- whether the operation is idempotent;
- which errors are retryable;
- how many attempts are allowed;
- whether there is a delay or backoff;
- whether the downstream operation has already produced side effects.

A middleware pipeline makes retries easy to place, but it does not make them automatically safe.

---

## 13. Testing middleware

Middleware should be tested independently and as part of the composed pipeline.

### 13.1 Test short-circuiting

An authentication middleware should reject an unauthenticated request without calling the next stage.

A test can provide a downstream function that records whether it was invoked.

Verify that the flag remains false after rejection.

### 13.2 Test execution order

A timing or logging pipeline can record stage names into a vector.

For example:

```text
logging-before
authentication-before
handler
authentication-after
logging-after
```

The test can compare the recorded sequence with the expected order.

This verifies both forward and return execution.

### 13.3 Test error propagation

Make the handler return a known error.

Verify that:

- the error reaches the pipeline boundary;
- logging middleware observes it;
- no stage silently converts it into success;
- resource guards are dropped.

### 13.4 Test middleware more than once

A middleware component should behave predictably across multiple requests.

Be careful with middleware that stores mutable per-request state inside a long-lived shared instance.

Request-specific state should generally live in the request or in a request-scoped object, not in shared middleware fields.

### 13.5 Test cancellation in asynchronous pipelines

For async middleware, test:

- timeout expiration;
- client cancellation;
- task abortion;
- resource cleanup;
- behavior when downstream operations have already produced side effects.

Cancellation tests are particularly important when middleware manages transactions, locks, or external requests.

---

## 14. When to use middleware and pipelines

Middleware is useful when several operations must consistently wrap a common execution path.

Typical examples include:

- HTTP request processing;
- authentication and authorization;
- request tracing;
- logging;
- metrics;
- rate limiting;
- validation;
- error conversion;
- response compression;
- database transaction boundaries;
- message-processing pipelines.

It is less useful when:

- there are only one or two ordinary function calls;
- the stages do not share a meaningful execution boundary;
- ordering is irrelevant;
- middleware abstractions hide rather than clarify behavior;
- a direct function composition is easier to understand.

Do not turn every business operation into middleware.

Business logic belongs in the appropriate domain or application service.

Middleware should generally handle concerns that apply around that operation.

---

## 15. Common mistakes

### 15.1 Incorrect middleware ordering

Authentication, authorization, and rate limiting can produce different behavior depending on their order.

Document the intended order and test it.

### 15.2 Calling `next` more than once

A middleware that calls the downstream function twice may duplicate side effects.

This is especially dangerous for payments, order creation, and other non-idempotent operations.

Define whether a stage may invoke `next` zero, one, or multiple times.

For ordinary request middleware, once is usually the intended policy.

### 15.3 Forgetting post-processing

A middleware stage that only calls `next` and returns its result may not need to be middleware at all.

Use the wrapping behavior deliberately when timing, tracing, cleanup, or response transformation is required.

### 15.4 Hiding the pipeline order

Global registration or implicit middleware discovery can make execution order difficult to understand.

Prefer an explicit composition point.

### 15.5 Swallowing errors

Converting every error into a generic successful response hides failures.

Propagate errors or convert them according to a deliberate policy.

### 15.6 Holding locks or transactions unnecessarily

Middleware may wrap the entire downstream pipeline.

If it acquires a lock or transaction, that resource may remain held for the full duration of all downstream operations.

Keep resource lifetimes deliberate.

### 15.7 Assuming cancellation reverses side effects

Dropping an asynchronous task does not necessarily undo an operation already accepted by an external service.

Use idempotency, compensating actions, and explicit transaction policies where necessary.

### 15.8 Treating middleware as a replacement for domain services

Middleware should not become the place where payment rules, order transitions, or business workflows are implemented.

Keep cross-cutting request concerns separate from domain behavior.

---

## 16. Exercises

### Exercise 1 — Add authentication

Extend the original pipeline with authentication middleware.

Requirements:

- inspect an authentication value in the request;
- reject unauthenticated requests;
- return an appropriate response;
- ensure the endpoint handler does not run after rejection.

### Exercise 2 — Implement post-response timing

Create timing middleware that:

1. records the start time;
2. invokes the next stage;
3. records the elapsed duration;
4. returns the original response.

Explain why timing middleware must wrap the downstream call rather than execute only before it.

### Exercise 3 — Compare closure and trait middleware

Implement a simple logging stage using:

- a closure;
- a struct implementing a middleware trait.

Compare readability, reuse, captured dependencies, and composition.

Explain which implementation you would use in a small application and which you would use in a larger middleware system.

### Exercise 4 — Add cancellation-aware async middleware

Design an asynchronous middleware stage that wraps a downstream operation.

Explain:

- how the next stage is represented;
- how cancellation propagates;
- what happens to resources held by the middleware;
- why external side effects may survive cancellation.

You may use an asynchronous Rust runtime for this exercise.

### Exercise 5 — Test stage ordering

Create a pipeline with:

```text
Logging
Authentication
Rate Limiting
Handler
```

Record each stage's execution.

Test both successful and rejected requests.

Verify the exact order in which stages execute before and after the handler.

### Exercise 6 — Add error logging

Create middleware that logs downstream errors and propagates them unchanged.

Explain why logging an error and swallowing it are different behaviors.

### Exercise 7 — Add a retry stage

Create retry middleware for a read-only operation.

Define:

- maximum attempts;
- retryable errors;
- delay or backoff;
- final failure behavior.

Then explain why the same middleware cannot safely be applied to a payment operation without additional idempotency guarantees.

### Exercise 8 — Resource cleanup

Create middleware that acquires a resource guard before invoking the next stage.

Test that the guard is dropped when:

- the handler succeeds;
- the handler returns an error;
- the middleware exits early.

Explain when explicit cleanup is needed instead of relying only on `Drop`.

---

## Chapter summary

Middleware and pipelines provide a way to compose ordered stages around a common execution path.

A stage can inspect or modify a request, stop processing, invoke the next stage, inspect the response, or propagate an error.

Rust closures, traits, and ordinary functions are all suitable tools for implementing middleware. The appropriate choice depends on the complexity and reuse requirements of the pipeline.

A well-designed pipeline makes several things explicit:

- stage ordering;
- request and response ownership;
- short-circuit behavior;
- error propagation;
- resource lifetimes;
- cancellation;
- downstream invocation rules.

Middleware is closely related to Chain of Responsibility, but its typical emphasis is wrapping downstream execution with cross-cutting behavior.

The central design principle is:

**Keep cross-cutting behavior in explicit, composable stages, and make the order and lifecycle of those stages part of the system's design.**