# Chapter 20

# Chain of Responsibility: Passing a Request Along

## Learning objectives

By the end of this chapter, you should be able to:

- Model a request that may be handled by several components.
- Separate the selection of a handler from the behaviour of that handler.
- Implement static and dynamic chains in Rust.
- Represent the outcomes of handling explicitly: handled, rejected, or continue.
- Understand how ownership and borrowing influence request propagation.
- Control handler ordering and short-circuit behaviour.
- Distinguish Chain of Responsibility from ordinary function pipelines and middleware.
- Decide when a chain is useful and when a simpler design is preferable.

## 1. The problem: a request with many possible owners

Imagine a payment service receiving a request to transfer money.

Before the transfer can happen, several conditions must be checked:

1. The requester must be authenticated.
2. The requester must be authorised to perform the operation.
3. The requested amount must be within the permitted limit.
4. The request must satisfy the application's policies.
5. A domain component must eventually process the transfer.

A straightforward implementation might put every condition into one large function:

```rust
fn process_payment(request: Request) -> Result<(), &'static str> {
    if request.token.is_none() {
        return Err("unauthenticated");
    }

    if request.amount_cents > 10_000 {
        return Err("limit exceeded");
    }

    // More policy checks...

    println!("payment processed");
    Ok(())
}
```

This works while the number of checks is small. But imagine adding tenant restrictions, fraud detection, account status checks, regional policies, and different payment rules.

The function gradually becomes responsible for selecting the next operation, checking every condition, and deciding what happens when a condition fails.

The problem is not necessarily the number of lines. It is the growing number of responsibilities and the difficulty of changing their order independently.

For example, authentication should happen before a protected operation. A fraud check might need to happen before a payment is authorised. Some requests might be handled by one component while others need to continue to another.

Chain of Responsibility addresses this design pressure by allowing a request to pass through an ordered collection of handlers.

## 2. What is Chain of Responsibility?

Chain of Responsibility is a behavioural design pattern in which several components are given an opportunity to handle a request.

Each handler makes a decision:

- **Handle:** This component has completed the request.
- **Continue:** This component cannot finish the request, so it passes it to the next handler.
- **Reject:** The request must not proceed.

The caller does not need to know which particular handler will eventually handle the request. It only needs to initiate the chain.

Conceptually:

```text
                 Request
                    |
                    v
             Authentication
                    |
          +---------+---------+
          |         |         |
       Reject    Continue   Handled
                    |
                    v
               Authorization
                    |
          +---------+---------+
          |         |         |
       Reject    Continue   Handled
                    |
                    v
                Limit Check
                    |
          +---------+---------+
          |         |         |
       Reject    Continue   Handled
                    |
                    v
               Domain Handler
```

A handler does not need to know the complete chain. It only needs to understand its own responsibility and the contract for passing the request onward.

This is the important distinction: **the chain coordinates the opportunity to handle a request; individual handlers implement the actual handling decisions.**

## 3. Representing handler outcomes in Rust

Rust's enums are a natural fit for the three possible outcomes.

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Request {
    token: Option<String>,
    amount_cents: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum ChainResult {
    Handled,
    Continue(Request),
    Rejected(&'static str),
}
```

Let's examine these variants.

### `Handled`

The request has been completed. The chain should stop.

A later handler should not receive the same request because there is no remaining work for this chain to perform.

### `Continue(Request)`

The current handler has decided not to complete the request, but the request is still eligible for further processing.

The request is returned so that the next handler can receive it.

Notice that `Continue` contains a `Request`, not merely a boolean. This allows a handler to pass an updated request along the chain.

### `Rejected(&'static str)`

The request cannot proceed.

A rejection is different from a handler declining to handle something. A handler that returns `Continue` is saying that another component may be able to process the request. A handler that returns `Rejected` is saying that the chain must stop.

This distinction is essential. Treating every unsuccessful check as `Continue` could allow a request that should have been denied to reach a later handler.

## 4. Defining the handler interface

A trait gives every handler a common interface.

```rust
trait Handler {
    fn handle(&self, request: Request) -> ChainResult;
}
```

The method receives a request by value and returns a `ChainResult`.

This ownership choice is deliberate. The handler owns the request while processing it. If it wants the chain to continue, it must return the request inside `ChainResult::Continue`.

That gives us a clear ownership transfer:

```text
Chain owns Request
       |
       v
Handler receives Request
       |
       v
Handler returns Continue(Request)
       |
       v
Chain receives Request again
       |
       v
Next Handler receives Request
```

There is no need to clone the request merely to move it from one handler to another.

The trade-off is that a handler cannot simply discard the request and still continue. It must return the request explicitly.

For requests containing large data structures, this ownership model can be useful because moving a value does not normally copy its underlying contents. However, the design should be reconsidered if handlers need only inspect a request and should not consume or modify it.

## 5. Implementing the first handlers

Let's implement authentication and a payment limit.

### Authentication handler

```rust
struct Authentication;

impl Handler for Authentication {
    fn handle(&self, request: Request) -> ChainResult {
        if request.token.is_some() {
            ChainResult::Continue(request)
        } else {
            ChainResult::Rejected("unauthenticated")
        }
    }
}
```

The handler checks whether a token exists.

If it does, the request continues. Otherwise, the chain stops with a rejection.

This is a deliberately simplified authentication example. A real system would validate the token's authenticity, expiration, issuer, audience, and other relevant claims. Merely checking that an `Option` contains a value is not authentication.

### Limit handler

```rust
struct Limit;

impl Handler for Limit {
    fn handle(&self, request: Request) -> ChainResult {
        if request.amount_cents <= 10_000 {
            ChainResult::Continue(request)
        } else {
            ChainResult::Rejected("limit exceeded")
        }
    }
}
```

This handler enforces a maximum amount of 10,000 cents.

It does not need to know whether authentication has already happened. It only needs to enforce its own rule.

That separation makes the handlers easier to understand and test individually.

## 6. Running the chain

We now need a component that coordinates the handlers.

```rust
fn run_chain(
    handlers: &[&dyn Handler],
    request: Request,
) -> ChainResult {
    let mut current = request;

    for handler in handlers {
        match handler.handle(current) {
            ChainResult::Handled => {
                return ChainResult::Handled;
            }

            ChainResult::Continue(request) => {
                current = request;
            }

            rejected @ ChainResult::Rejected(_) => {
                return rejected;
            }
        }
    }

    ChainResult::Continue(current)
}
```

Let's walk through this function.

### Step 1: Receive the request

```rust
let mut current = request;
```

The chain takes ownership of the original request and stores it as the current request.

### Step 2: Visit each handler

```rust
for handler in handlers {
```

The handlers are processed in the order in which they appear in the slice.

This is important: Chain of Responsibility does not automatically determine the correct order. The composition of the chain determines it.

### Step 3: Interpret the outcome

```rust
match handler.handle(current) {
```

Every handler receives ownership of the current request.

There are three possible outcomes.

**Handled:**

```rust
ChainResult::Handled => {
    return ChainResult::Handled;
}
```

The chain terminates successfully.

**Continue:**

```rust
ChainResult::Continue(request) => {
    current = request;
}
```

The request is returned to the chain and becomes the input for the next handler.

**Rejected:**

```rust
rejected @ ChainResult::Rejected(_) => {
    return rejected;
}
```

The rejection is returned immediately. No subsequent handler executes.

### Step 4: What happens when nobody handles the request?

```rust
ChainResult::Continue(current)
```

If every handler returns `Continue`, the chain finishes without any handler claiming to have completed the request.

This is not necessarily an error. It means the request remains unhandled.

The caller must decide what that means. It might return a not-found response, invoke a default handler, or report that no component accepted the request.

This distinction is important in systems where a chain is responsible for finding an appropriate handler rather than guaranteeing that one exists.

### Complete example

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Request {
    token: Option<String>,
    amount_cents: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum ChainResult {
    Handled,
    Continue(Request),
    Rejected(&'static str),
}

trait Handler {
    fn handle(&self, request: Request) -> ChainResult;
}

struct Authentication;

impl Handler for Authentication {
    fn handle(&self, request: Request) -> ChainResult {
        if request.token.is_some() {
            ChainResult::Continue(request)
        } else {
            ChainResult::Rejected("unauthenticated")
        }
    }
}

struct Limit;

impl Handler for Limit {
    fn handle(&self, request: Request) -> ChainResult {
        if request.amount_cents <= 10_000 {
            ChainResult::Continue(request)
        } else {
            ChainResult::Rejected("limit exceeded")
        }
    }
}

fn run_chain(
    handlers: &[&dyn Handler],
    request: Request,
) -> ChainResult {
    let mut current = request;

    for handler in handlers {
        match handler.handle(current) {
            ChainResult::Handled => {
                return ChainResult::Handled;
            }

            ChainResult::Continue(request) => {
                current = request;
            }

            rejected @ ChainResult::Rejected(_) => {
                return rejected;
            }
        }
    }

    ChainResult::Continue(current)
}

fn main() {
    let authentication = Authentication;
    let limit = Limit;

    let handlers: [&dyn Handler; 2] = [
        &authentication,
        &limit,
    ];

    let request = Request {
        token: Some("valid-token".to_owned()),
        amount_cents: 500,
    };

    let result = run_chain(&handlers, request);

    println!("{result:?}");
}
```

The example uses a slice of trait-object references. Each handler has a different concrete type, but both implement the same `Handler` interface.

The chain can therefore process them uniformly.

## 7. Handler order is part of the design

A chain is ordered, and changing that order can change the system's behaviour.

Consider these two arrangements:

```text
Authentication -> Authorization -> Limit
```

and:

```text
Limit -> Authentication -> Authorization
```

Both contain the same handlers, but they do not necessarily have the same behaviour.

For example, performing an expensive policy check before authentication may waste resources. Performing a protected operation before authorisation would be a security defect.

This means the chain's composition is not merely a list of implementation details. It is part of the system's policy.

When designing a chain, ask:

- Which checks must happen before other checks?
- Which handlers are allowed to modify the request?
- Which handlers can terminate the chain?
- Can a handler be skipped safely?
- What happens when every handler declines?
- Is the chain order fixed or configurable?

A useful practice is to construct the chain in one clearly identifiable place, rather than allowing unrelated parts of the application to assemble their own versions of it.

This also makes ordering easier to test.

## 8. Static chains and dynamic chains

Rust gives us several ways to represent a sequence of handlers.

The right choice depends on whether the sequence is known at compile time or must be assembled at runtime.

### 8.1 Static chain

A static chain is appropriate when the stages are known and do not need to be replaced dynamically.

For example:

```rust
fn validate(request: &Request) -> Result<(), &'static str> {
    if request.amount_cents == 0 {
        Err("zero amount")
    } else {
        Ok(())
    }
}

fn process(request: &Request) -> Result<(), &'static str> {
    validate(request)?;

    println!(
        "processed {} cents",
        request.amount_cents
    );

    Ok(())
}
```

The `?` operator propagates an error immediately if validation fails.

This is a straightforward sequence of operations. It is often better described as a **pipeline** than a Chain of Responsibility object graph.

Every stage runs in a defined sequence unless an earlier stage returns an error.

A pipeline is usually a better choice when every stage has a known responsibility and the sequence itself is the important part.

### 8.2 Dynamic chain with trait objects

Sometimes handlers must be selected at runtime.

Examples include:

- Optional policy checks loaded from configuration.
- Application extensions or plugins.
- Different validation stages for different customers.
- A configurable request-processing system.

A vector of boxed trait objects can represent such a chain:

```rust
let handlers: Vec<Box<dyn Handler>> = vec![
    Box::new(Authentication),
    Box::new(Limit),
];
```

The chain runner can accept a slice of boxed handlers:

```rust
fn run_dynamic_chain(
    handlers: &[Box<dyn Handler>],
    request: Request,
) -> ChainResult {
    let mut current = request;

    for handler in handlers {
        match handler.handle(current) {
            ChainResult::Handled => {
                return ChainResult::Handled;
            }

            ChainResult::Continue(request) => {
                current = request;
            }

            rejected @ ChainResult::Rejected(_) => {
                return rejected;
            }
        }
    }

    ChainResult::Continue(current)
}
```

This version uses the same handling contract as the earlier example.

The difference is how the handlers are stored.

`Box<dyn Handler>` provides an owned trait object. Each handler is stored behind a pointer, and calls use dynamic dispatch.

This gives the application flexibility to construct different chains at runtime.

However, it introduces trade-offs:

- Each boxed handler requires an allocation.
- Calls use dynamic dispatch rather than direct static dispatch.
- The collection owns its handlers.
- The concrete handler types are not known to the chain runner.

These costs are not automatically problematic. They are simply part of the design decision.

For a short, fixed chain, a slice of references may be simpler. For a configurable chain, a vector of boxed handlers may be more appropriate.

### 8.3 Closed sequences with enums

If the possible stages are known and limited, an enum can be a better representation.

```rust
enum Stage {
    Authenticate,
    CheckLimit,
    Process,
}
```

The application can iterate through the stages and use a `match` to execute each one.

This gives exhaustive handling: the compiler can help identify missing stage cases when the enum changes.

An enum is useful when the set of possible stages is closed and controlled by the application.

A trait-object chain is more suitable when new implementations need to be introduced without modifying a central `match` statement.

Neither representation is universally superior. Choose according to whether the system needs an open set of handlers or a closed set of stages.

## 9. Ownership: moving or borrowing the request

The original implementation passes `Request` by value:

```rust
fn handle(&self, request: Request) -> ChainResult;
```

This is useful when a handler may transform the request and return the updated value.

For example, a handler might normalise a field, attach validated metadata, or remove information that should not reach later stages.

But what if handlers only need to inspect the request?

In that case, borrowing is often simpler:

```rust
enum CheckResult {
    Handled,
    Continue,
    Rejected(&'static str),
}

trait Check {
    fn check(&self, request: &Request) -> CheckResult;
}
```

The chain retains ownership of the request. Each handler receives only a shared reference.

This has different semantics:

| Passing by value | Passing by reference |
|---|---|
| Handler owns the request during the call | Chain retains ownership |
| Handler can consume or transform the request | Handler can inspect without taking ownership |
| Updated request must be returned to continue | No request needs to be returned |
| Useful for transformation stages | Useful for validation and inspection |

There is also a third possibility: handlers can return a modified request or a separate context while borrowing other data.

The important point is not to choose one ownership model simply because a pattern example uses it. Choose the model that represents the actual responsibilities of the handlers.

For example, a validation chain that only checks a request should not require every handler to take ownership and return the entire request.

## 10. Request transformation and shared context

Not every chain is purely about deciding whether a request is valid.

Some handlers enrich the request with additional information.

Consider a request that initially contains only a user identifier. An authentication handler may establish an authenticated identity, and a later policy handler may use that identity.

There are several ways to model this:

- Add validated information to the request itself.
- Pass a separate context alongside the request.
- Return a new request type from a stage.
- Store shared application services separately from request-specific data.

For a larger system, a separate context can prevent the request from becoming a container for every piece of information discovered during processing.

For example:

```rust
struct Request {
    amount_cents: u64,
}

struct RequestContext {
    authenticated_user: Option<u64>,
    tenant_id: Option<u64>,
}
```

A production design might pass both values through the chain:

```rust
struct ProcessingInput {
    request: Request,
    context: RequestContext,
}
```

This separates the original input from the information accumulated during processing.

It also makes an important security distinction visible: data supplied by a caller is not automatically trustworthy just because it exists in a request structure. Authentication and authorisation results must be established by trusted components.

## 11. Chain of Responsibility versus pipelines

These designs can look similar because both process data through ordered stages.

However, their intentions are different.

### Pipeline

A pipeline is a sequence of transformations or operations.

```text
Input -> Validate -> Transform -> Store -> Output
```

Each stage normally has a defined place in the sequence.

The central question is:

**Which operations must happen, and in what order?**

### Chain of Responsibility

A chain gives multiple handlers an opportunity to handle a request.

```text
Request -> Handler A -> Handler B -> Handler C
```

A handler may finish the request, reject it, or pass it onward.

The central question is:

**Which component is responsible for handling this particular request?**

A chain can also contain validation stages that all need to run. At that point, it may be more accurate to call the design a pipeline.

Do not force the Chain of Responsibility pattern onto every sequence of functions. A simple sequence of function calls is often easier to read and maintain.

## 12. Chain of Responsibility versus middleware

Middleware is a particularly common form of request processing in web applications.

An HTTP request might pass through:

```text
HTTP Request
     |
     v
Logging Middleware
     |
     v
Authentication Middleware
     |
     v
Rate Limiting Middleware
     |
     v
Route Handler
     |
     v
HTTP Response
```

Middleware often performs work both before and after the next component executes.

For example, logging middleware might record the incoming request, invoke the next component, and then record the response.

That is more than simply deciding whether to handle a request.

A simplified middleware interface might look like:

```rust
trait Middleware {
    fn handle(
        &self,
        request: Request,
        next: &dyn Fn(Request) -> Response,
    ) -> Response;
}
```

This is illustrative rather than a complete web framework implementation. Real middleware APIs need to define error propagation, asynchronous execution, request and response types, and ownership of the next handler.

The important distinction is that middleware commonly wraps the execution of later stages, while a basic Chain of Responsibility handler decides whether to handle, reject, or pass a request onward.

The two ideas can overlap. Middleware is often implemented using chained components, but not every Chain of Responsibility implementation is middleware.

For a more detailed middleware discussion, see Chapter 35.

## 13. Error handling: rejection is not the same as failure

A production chain should distinguish different kinds of outcomes.

Consider these situations:

- The user is not authorised.
- The request exceeds a configured limit.
- A database connection fails.
- A handler encounters an unexpected internal error.
- No handler accepts the request.

These situations should not automatically become the same outcome.

A rejection is often an expected decision made by a handler. A database failure is an operational error. An unhandled request is a result of the chain's routing behaviour.

A more expressive design might use:

```rust
enum ChainResult {
    Handled,
    Continue(Request),
    Rejected(RejectReason),
}

enum RejectReason {
    Unauthenticated,
    Unauthorized,
    LimitExceeded,
}
```

And the handler interface could return:

```rust
trait Handler {
    fn handle(
        &self,
        request: Request,
    ) -> Result<ChainResult, HandlerError>;
}
```

Now the outer `Result` represents an operational failure, while `ChainResult` represents the normal control-flow decision.

This distinction becomes valuable when handlers interact with databases, network services, or other fallible resources.

Do not turn every failure into `Continue`. A temporary database outage does not mean that another handler should attempt to process the same operation unless the system explicitly defines such a fallback.

## 14. Common mistakes

### 14.1 Treating every unsuccessful check as continuation

A failed authentication check must not simply pass the request onward.

Use `Continue` only when another handler is allowed to attempt handling the request.

### 14.2 Confusing rejection with unhandled requests

A request that no handler accepts is not necessarily rejected.

These outcomes have different meanings and may require different responses from the caller.

### 14.3 Making handler order accidental

The order of handlers can affect correctness and security.

Construct the chain deliberately and test its order.

### 14.4 Giving every handler too many responsibilities

A handler that authenticates users, checks quotas, modifies payments, and writes logs is not meaningfully separated from the original large function.

Keep each handler focused on a clear responsibility.

### 14.5 Using trait objects when a simple pipeline is enough

A vector of boxed handlers is useful when runtime composition is needed.

It is unnecessary complexity when the stages are fixed and a few ordinary function calls express the process clearly.

### 14.6 Hiding operational failures

A handler should not silently convert network or database failures into a rejection or continuation.

Represent operational errors separately when the system needs to distinguish them.

### 14.7 Allowing untrusted data to become trusted context

A request may contain a claimed user ID, role, or tenant ID.

A handler must not treat caller-provided claims as verified identity or permission information. Trusted context should come from an authenticated and authorised source.

### 14.8 Forgetting that handlers may have side effects

A handler might send a notification, write to a database, or charge a payment method.

If a later handler rejects the request, those earlier side effects do not automatically disappear.

The chain is not a transaction manager. If the stages perform irreversible operations, their ordering and failure semantics need careful design.

## 15. When should you use Chain of Responsibility?

Use it when:

- Several independent components may handle the same kind of request.
- The appropriate handler depends on the request or runtime configuration.
- A handler should be able to stop processing or pass the request onward.
- You want to add or remove handlers without rewriting one large conditional function.
- The system benefits from independently testable handling components.

Avoid it when:

- There is only one possible handler.
- Every stage must execute in a fixed sequence.
- A normal `match` expression is clearer.
- The chain makes control flow harder to understand.
- Handler ordering and side effects cannot be controlled reliably.

A useful design question is:

**Am I trying to find the component responsible for a request, or am I simply trying to execute a known sequence of operations?**

The first may justify Chain of Responsibility. The second is often a pipeline.

## 16. Testing a chain

Testing handlers individually is not enough. The chain itself has important behaviour that should be verified.

For example, the following cases deserve tests:

1. A rejected request stops the chain.
2. A handled request stops the chain.
3. A continued request reaches the next handler.
4. A modified request is the one received by the next handler.
5. Handler ordering is preserved.
6. A request that no handler accepts remains unhandled.

A small test handler can help verify ordering and short-circuit behaviour:

```rust
struct AlwaysReject;

impl Handler for AlwaysReject {
    fn handle(&self, _request: Request) -> ChainResult {
        ChainResult::Rejected("test rejection")
    }
}
```

You can place it before another handler and verify that the later handler is never reached.

For more complicated chains, a test handler can record whether it was called. This makes it possible to verify not just the final result, but also the execution path.

## 17. Exercises

### Exercise 1 — Add an authorization handler

Create an `Authorization` handler.

It should check whether a request is allowed to perform a particular operation. A request that fails authorisation must be rejected rather than continued.

### Exercise 2 — Distinguish handled and not handled

Add a handler that recognises a particular request type and completes it.

If the request is not relevant to that handler, it should return `Continue`.

Think about why this is different from returning `Rejected`.

### Exercise 3 — Change the request

Add a handler that modifies a request before passing it to the next handler.

For example, introduce a validated field or normalise a value.

Verify that the next handler receives the updated request.

### Exercise 4 — Test short-circuit behaviour

Create three handlers:

- The first continues.
- The second rejects.
- The third records whether it was called.

Verify that the third handler is never executed.

Then change the second handler to continue and verify that the third one is reached.

### Exercise 5 — Compare a chain with a typed pipeline

Implement the same validation process in two ways:

1. A Chain of Responsibility using a `Handler` trait.
2. A sequence of ordinary functions using `Result` and the `?` operator.

Compare the two designs.

Which one communicates the intended behaviour more clearly?

### Exercise 6 — Build a dynamic chain

Replace the fixed handler slice with:

```rust
Vec<Box<dyn Handler>>
```

Construct the chain at runtime and execute it.

Consider what the vector owns and why trait objects are useful here.

### Exercise 7 — Separate operational errors

Change the handler interface to return:

```rust
Result<ChainResult, HandlerError>
```

Introduce an operational error, such as a failed external service call.

Keep that error distinct from an ordinary request rejection.

### Exercise 8 — Explain middleware

Describe how HTTP middleware relates to Chain of Responsibility.

Explain why middleware often needs to invoke the next component and then continue executing after that component returns.

## Chapter summary

Chain of Responsibility distributes request handling across an ordered collection of components.

Each handler can:

- Complete the request.
- Pass it to the next handler.
- Reject it.

Rust can express this design with traits, enums, references, boxed trait objects, and closures.

The choice of representation depends on the system:

- Use trait handlers when different components need a common handling interface.
- Use trait objects when the chain must be assembled dynamically.
- Use enums when the possible stages form a closed set.
- Use ordinary functions when a simple, fixed pipeline is all that is required.

Ownership is part of the design. Passing a request by value allows handlers to transform and return it, while borrowing is often more appropriate when handlers only need to inspect it.

Most importantly, the chain's order, short-circuit behaviour, error semantics, and side effects must be deliberate.

**The pattern is not about making every operation a handler. It is about giving multiple independent components an opportunity to take responsibility for a request without forcing the caller to select the responsible component itself.**

## Further reading

- Gang of Four — *Design Patterns: Elements of Reusable Object-Oriented Software*, Chain of Responsibility.
- Rust documentation — Traits and trait objects.
- Rust documentation — `Result` and error propagation.
- Chapter 35 — Middleware pipelines.