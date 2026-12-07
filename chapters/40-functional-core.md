# Chapter 40 

# Functional Core and Imperative Shell

## Learning objectives

By the end of this chapter, you should be able to:

- Keep decision-making logic pure and deterministic.
- Isolate I/O and other side effects in an imperative shell.
- Represent decisions and requested side effects explicitly.
- Separate state transitions from state persistence.
- Test domain decisions without databases, filesystems, or network connections.
- Understand how Rust's ownership and borrowing model supports this architecture.
- Recognize the benefits and limitations of functional-core design.
- Compose programs whose behavior is easier to reason about.

## 1. The report that cannot be unit tested

Imagine an application that generates financial reports.

A single function performs all of the following:

1. Opens a file.
2. Reads transaction records.
3. Parses the records.
4. Calculates totals.
5. Writes the report to another file.
6. Logs the operation.
7. Handles filesystem errors.

At first, this might seem convenient. Everything happens in one place.

However, consider what happens when you want to test the calculation.

You don't actually want to test the filesystem, file permissions, parsing, logging, or output generation. You only want to verify that a collection of transactions produces the correct total.

When these responsibilities are combined, testing one decision requires setting up unrelated infrastructure.

The underlying problem is that the function combines two fundamentally different kinds of work:

- **Decision-making:** calculating totals, validating values, determining what should happen.
- **Effect execution:** reading files, writing files, printing output, communicating with external systems.

These responsibilities have different characteristics.

Decision-making can often be deterministic: the same inputs produce the same outputs.

Effect execution interacts with an environment that can change independently of the program.

A filesystem can become unavailable. A network request can time out. A database can reject a write. A clock advances even when the program is not executing.

The Functional Core, Imperative Shell pattern separates these responsibilities.

## 2. Understanding the functional core and imperative shell

The architecture has two conceptual parts.

### Functional core

The functional core contains the program's decision-making logic.

It receives inputs, evaluates rules, calculates results, validates transitions, and returns outputs.

Ideally, it does not directly:

- Read or write files.
- Access a database.
- Send network requests.
- Print to the terminal.
- Modify global state.
- Read the current time.
- Generate unpredictable values.

Instead, it works with values provided to it.

For example:

```rust
#[derive(Clone)]
struct Transaction {
    amount_cents: i64,
}

fn summarize(transactions: &[Transaction]) -> i64 {
    transactions
        .iter()
        .map(|transaction| transaction.amount_cents)
        .sum()
}
```

The function receives a slice of transactions and calculates their total.

It does not know where the transactions came from. They could have been loaded from a database, read from a file, received through an API, or constructed directly inside a test.

That independence makes the function easier to understand and test.

### Imperative shell

The imperative shell handles interaction with the outside world.

It is responsible for:

- Loading input.
- Reading and writing files.
- Communicating with databases.
- Making network requests.
- Printing output.
- Managing external resources.
- Handling the execution order of operations.
- Passing relevant data into the functional core.

For example:

```rust
fn run() {
    let transactions = vec![
        Transaction { amount_cents: 100 },
        Transaction { amount_cents: -25 },
    ];

    let total = summarize(&transactions);

    println!("{}", total);
}

fn main() {
    run();
}
```

Here, `run` acts as the shell. It prepares the input, calls the core, and displays the result.

The core performs the calculation. The shell decides how the calculation participates in the larger application.

The original report example therefore becomes a simple separation:

```text
              IMPERATIVE SHELL
                     |
              Load transactions
                     |
                     v
              FUNCTIONAL CORE
                     |
               Calculate total
                     |
                     v
              Return calculation
                     |
                     v
              IMPERATIVE SHELL
                     |
                Print report
```

The shell surrounds the core. The core does not need to know how the shell obtains its inputs or uses its outputs.

## 3. What does pure actually mean?

The word *pure* has a specific meaning in functional programming.

A pure function has two important properties:

1. Its result depends only on its inputs.
2. Evaluating it does not produce externally observable side effects.

Consider:

```rust
fn calculate_area(width: u32, height: u32) -> u32 {
    width * height
}
```

For the same inputs, the function produces the same result.

It also does not modify external state, access a file, or communicate with another system.

Now consider:

```rust
fn current_balance() -> i64 {
    // Reads a changing global balance.
    todo!()
}
```

Even if the function takes no arguments, its output may change between calls because it depends on external state.

It is therefore not pure.

### Referential transparency

A useful concept associated with pure functions is *referential transparency*.

An expression is referentially transparent when it can be replaced by its resulting value without changing the program's behavior.

For example:

```rust
let area = calculate_area(10, 5);
```

Since the function is pure, this expression can be understood as:

```rust
let area = 50;
```

The replacement does not change observable behavior.

This property makes pure code easier to reason about because you can analyze expressions independently of the environment.

### Pure does not simply mean immutable

Purity and immutability are related, but they are not identical.

A function can use mutable local variables and still be pure if those mutations remain internal and do not produce observable side effects.

Similarly, Rust allows mutation through references, but a function that modifies externally visible state is not pure merely because it uses Rust's type system.

The important question is not whether a variable uses `mut`.

The important question is whether evaluating the function changes something outside its isolated computation.

### Purity does not guarantee that a function is harmless

A pure function can still:

- Consume excessive memory.
- Take an unreasonable amount of CPU time.
- Overflow arithmetic.
- Panic.
- Produce an incorrect result.

Purity describes how a function interacts with state and effects. It does not guarantee correctness, performance, or safety from every failure.

For example, the multiplication in `calculate_area` can overflow for sufficiently large inputs when compiled with overflow checking disabled.

Purity is an architectural property, not a substitute for careful implementation.

## 4. Separating decisions from effects

The most important idea behind this pattern is that a program can decide what should happen without immediately performing that action.

Consider an order-processing application.

After evaluating an order, the application might determine that it should:

- Mark the order as approved.
- Save the updated order.
- Send a confirmation email.
- Publish an order-approved event.

The first part is decision-making. The remaining operations interact with external systems.

A common mistake is to place all of this in one function:

```text
process_order()
    |
    +-- Validate order
    |
    +-- Update database
    |
    +-- Send email
    |
    +-- Publish event
```

Now the business decision and the execution of external operations are tightly connected.

A better design separates the decision from the execution:

```text
             FUNCTIONAL CORE
                    |
              Evaluate order
                    |
             Return decisions
                    |
                    v
             IMPERATIVE SHELL
                    |
             Execute decisions
                    |
          +---------+---------+
          |         |         |
        Database  Email     Event bus
```

The core determines what should happen. The shell performs the corresponding operations.

### Representing effects as data

One way to make this separation explicit is to return an enum describing the action that should be performed.

```rust
enum OrderEffect {
    SaveOrder,
    SendConfirmation,
    PublishApprovedEvent,
}
```

The core can return these effects as part of its result.

```rust
struct Order {
    approved: bool,
}

fn approve_order(
    order: &Order,
) -> Result<(Order, Vec<OrderEffect>), &'static str> {
    if order.approved {
        return Err("order is already approved");
    }

    let updated_order = Order {
        approved: true,
    };

    let effects = vec![
        OrderEffect::SaveOrder,
        OrderEffect::SendConfirmation,
        OrderEffect::PublishApprovedEvent,
    ];

    Ok((updated_order, effects))
}
```

The function evaluates the current order and produces:

- A new order state.
- A list of effects that the shell should execute.

It does not actually save the order, send an email, or publish an event.

The shell interprets the returned effects and performs the corresponding operations.

This is sometimes called representing effects as data or using a command-oriented approach.

It is important to understand that Rust does not automatically execute these effects. The enum is simply data describing requested work. The application must provide the code that interprets it.

### Why represent effects explicitly?

This separation provides several advantages.

**Testability:** You can test whether the core requests the correct operations without contacting external services.

**Visibility:** The program's decisions become explicit values that can be inspected.

**Control:** The shell can decide how to execute operations, including logging, retries, and error handling.

**Replaceability:** The same decision-making logic can work with different infrastructure implementations.

However, representing effects as data is not always necessary. For a small application, directly calling a narrow infrastructure interface from an application service may be simpler.

The objective is separation of responsibilities, not introducing an enum for every operation.

## 5. Pure state transitions

State transitions are another important application of this pattern.

A state transition takes an existing state and an operation, evaluates whether the operation is valid, and produces the resulting state.

Consider a bank account.

A withdrawal must satisfy certain conditions:

- The requested amount must be positive.
- The account must have sufficient funds.

These are business rules. They do not require a database.

The original example demonstrates this:

```rust
#[derive(Clone)]
struct Account {
    balance: i64,
}

fn withdraw(
    account: &Account,
    amount: i64,
) -> Result<Account, &'static str> {
    if amount <= 0 || amount > account.balance {
        Err("invalid withdrawal")
    } else {
        Ok(Account {
            balance: account.balance - amount,
        })
    }
}
```

The function receives an account and an amount.

It returns either:

- An error when the withdrawal is invalid.
- A new account value when the withdrawal is valid.

It does not update a database or communicate with a banking service.

The shell decides what to do with the resulting state.

For example:

```text
          Load account from storage
                     |
                     v
             Functional core
                     |
             Validate withdrawal
                     |
              Calculate result
                     |
                     v
             Return new account
                     |
                     v
             Imperative shell
                     |
              Persist new state
                     |
                     v
             External storage
```

The core owns the decision about whether the withdrawal is valid. The shell owns the interaction with storage.

### State transition as a mathematical function

A state transition can be represented as:

\[
T(S, C) \rightarrow S'
\]

Where:

- \(S\) is the current state.
- \(C\) is a command or requested operation.
- \(S'\) is the resulting state.

If the operation is invalid, the transition can return an error instead:

\[
T(S, C) \rightarrow Result(S', E)
\]

This is a useful way to think about application behavior.

Instead of asking, "How do I modify this account in the database?", ask:

1. What is the current account state?
2. What operation is being requested?
3. Is the operation valid?
4. What should the resulting state be?
5. What external operations are required to make that state durable?

The first four questions belong to the decision-making part of the system. The fifth belongs to effect execution.

### Does every transition need to return a new object?

No.

Returning a new state is a useful model, but it is not a mandatory Rust programming rule.

Rust ownership and borrowing allow several implementation strategies:

- Borrow existing state and calculate a new value.
- Consume an owned value and return an updated value.
- Mutate an exclusively borrowed value when the design permits it.

The choice depends on the domain, performance requirements, and ownership boundaries.

The architectural benefit comes from isolating the decision-making logic, not from copying every object.

For large structures, cloning an entire state just to represent a transition can be unnecessarily expensive. Prefer borrowing or carefully scoped mutation when appropriate.

## 6. Ownership and borrowing make the boundary explicit

Rust provides useful tools for implementing this architecture.

Consider the function:

```rust
fn summarize(transactions: &[Transaction]) -> i64
```

The function borrows a slice rather than taking ownership of the entire collection.

This communicates something important:

- The function can inspect the transactions.
- It does not own the collection.
- It cannot modify the collection through this immutable reference.
- The caller remains responsible for the collection's lifetime.

The shell can therefore load data, borrow it for calculation, and retain ownership of it.

This is a natural fit for separating computation from infrastructure.

### Borrowing avoids unnecessary copying

A common misconception is that functional programming requires copying data whenever a state changes.

That is not true.

Rust's borrowing system allows the core to calculate results from existing values without taking ownership or cloning entire structures.

For example:

```rust
fn is_withdrawal_valid(
    account: &Account,
    amount: i64,
) -> bool {
    amount > 0 && amount <= account.balance
}
```

This function only needs to inspect the account.

There is no reason to clone it.

### Ownership helps define responsibility

Think about the following responsibilities:

| Responsibility | Typical owner |
|---|---|
| Loading a record | Imperative shell |
| Validating a business operation | Functional core |
| Calculating a new state | Functional core |
| Saving a record | Imperative shell |
| Managing a database connection | Infrastructure |
| Deciding whether an operation is allowed | Functional core |

This division is not enforced automatically by Rust, but the language's ownership and visibility rules help express it clearly.

A well-designed API can make it difficult for decision-making code to acquire unnecessary access to infrastructure.

## 7. Time, randomness, and external state

Some business decisions appear to require external information.

For example:

- Is a subscription expired?
- Has a payment deadline passed?
- Should a random reward be selected?
- Is the current user eligible for a promotion?

These decisions may depend on the current time, random values, or external state.

That does not mean the core must directly access those resources.

Instead, the shell can obtain the necessary values and provide them as inputs.

Consider subscription expiration:

```rust
struct Subscription {
    expires_at: u64,
}

fn is_expired(
    subscription: &Subscription,
    current_time: u64,
) -> bool {
    current_time >= subscription.expires_at
}
```

The core receives the current time as an argument.

The shell obtains the actual time from the system clock.

This gives the core a stable input for each evaluation.

It also makes testing straightforward: you can provide a specific timestamp instead of waiting for the real clock.

The same principle applies to randomness.

Rather than generating random values inside decision-making logic, the shell can provide a generated value as an input. The core then determines what that value means according to the business rules.

The broader principle is:

**If a decision depends on information from the outside world, pass that information into the core instead of making the core discover it itself.**

## 8. Error handling across the boundary

Separating the core from the shell does not eliminate errors. It makes their responsibilities clearer.

Consider a withdrawal operation.

The core can return errors such as:

- Invalid withdrawal amount.
- Insufficient balance.
- Account not eligible for withdrawal.

These are domain-level failures. They describe why the operation is not allowed.

The shell may encounter different failures:

- Database connection unavailable.
- Transaction commit failed.
- Network timeout.
- Storage permission denied.

These are infrastructure or execution failures.

They should not be confused.

For example, an insufficient balance is not a database error. It is a business decision.

Similarly, a database outage does not mean that the withdrawal amount is invalid.

The architecture should preserve this distinction.

A useful conceptual flow is:

```text
Request
   |
   v
Imperative shell
   |
   +---- Load account
   |        |
   |        +---- Storage failure
   |
   v
Functional core
   |
   +---- Invalid operation
   |
   +---- Valid transition
              |
              v
       Imperative shell
              |
          Save state
              |
              +---- Persistence failure
```

There are two different categories of failure:

1. The operation is invalid according to business rules.
2. The operation is valid, but executing or persisting it fails.

Chapter 41, *Error Handling as an Architectural Concern*, explores how these errors should be represented and translated across application boundaries.

### A critical distinction: calculating state is not committing state

Suppose the core successfully calculates a new account balance.

That does not mean the database has been updated.

The shell still needs to persist the result.

If persistence fails, the application must decide how to handle the situation. It might retry, report failure, reload state, or use a transaction.

For concurrent systems, another process might modify the account between loading and saving it. A correct application may therefore need optimistic concurrency checks, locking, or database transactions.

A pure transition cannot solve these infrastructure problems by itself.

It makes the intended transition easier to reason about, but the shell remains responsible for making the operation reliable in the real world.

## 9. Testing the functional core

One of the strongest advantages of this architecture is that most business decisions can be tested without infrastructure.

Consider the withdrawal function.

A test can construct an account, request a withdrawal, and inspect the result.

No database is needed.

No network connection is needed.

No filesystem setup is needed.

You can test:

- A valid withdrawal.
- A negative withdrawal.
- A zero-value withdrawal.
- A withdrawal larger than the available balance.
- An account with no available balance.

Each test provides explicit input and checks the resulting output.

### Testing effect decisions

When the core returns effects as data, tests can also verify that the correct operations were requested.

For example, an approved order might be expected to return:

- A request to save the order.
- A request to send a confirmation.
- A request to publish an event.

The test can inspect these values without actually sending an email or publishing an event.

### Testing the shell

The shell still needs testing.

It is responsible for things the core deliberately avoids:

- Database integration.
- File handling.
- Network communication.
- Operation ordering.
- Retry behavior.
- Transaction boundaries.
- Resource cleanup.

These tests may require integration environments, test databases, in-memory adapters, or controlled test doubles.

The objective is not to eliminate integration testing.

It is to avoid making every business-rule test an integration test.

## 10. Concurrency and replayability

Pure functions can be easier to execute concurrently because they do not compete over shared mutable state.

If two computations receive independent inputs and have no observable side effects, they can often run independently.

For example, calculating summaries for multiple unrelated transaction groups does not inherently require synchronization.

However, this does not mean every pure function is automatically parallelizable. The program still needs to consider CPU cost, memory usage, scheduling, and data dependencies.

### Replayability

Another benefit is the ability to repeat a calculation using the same inputs.

Suppose an application records:

- The original state.
- The command that was submitted.
- The relevant external values supplied to the core.

The transition can be evaluated again using the same inputs.

This can be useful for debugging, auditing, deterministic tests, and reproducing failures.

However, replaying a decision is not the same as replaying its effects.

Running a calculation again is generally harmless. Sending the same payment request or email twice may not be.

External operations need their own reliability mechanisms, such as idempotency keys, deduplication, and durable event tracking.

This is another reason to keep effect execution separate from decision-making.

## 11. The trade-offs

The Functional Core, Imperative Shell pattern improves separation, but it is not free.

### Advantages

**1. Easier testing**

Decision-making functions can be tested without setting up infrastructure.

**2. Better reasoning**

Pure functions have explicit inputs and outputs. Their behavior is easier to understand independently.

**3. Reduced coupling**

Business rules do not need to know which database, filesystem, or network client the application uses.

**4. Easier reuse**

The same core logic can be used by a CLI, web server, background worker, or another interface.

**5. Improved concurrency opportunities**

Independent computations can often run without shared-state synchronization.

**6. More explicit state transitions**

Returning results makes it easier to inspect what changed and why.

### Costs and limitations

**1. Additional data movement**

Some designs return new state values instead of mutating existing objects. Copying large structures can increase memory use.

Rust borrowing can reduce this cost, and returning new values does not necessarily mean cloning everything.

**2. Effect orchestration remains complicated**

The shell still has to handle ordering, retries, partial failures, transactions, and resource cleanup.

Separating effects does not make them reliable automatically.

**3. More types and boundaries**

Representing commands, effects, and results explicitly can introduce additional types and code.

This is worthwhile when the separation provides real value, not when it merely adds ceremony.

**4. Some operations are inherently effectful**

Network servers, database adapters, device drivers, and operating-system interfaces necessarily interact with external state.

Trying to make every component pure is neither realistic nor useful.

**5. State can become expensive to reconstruct**

For large or frequently changing systems, producing new state values can be costly. Architecture must account for the data model and workload.

## 12. When should you use this pattern?

The pattern is especially useful when an application contains meaningful business rules mixed with external operations.

Examples include:

- Banking and financial applications.
- Order-processing systems.
- Inventory management.
- Pricing and billing engines.
- Report generation.
- Workflow systems.
- Validation-heavy APIs.
- Scheduling and eligibility systems.

It is also useful in smaller programs when a calculation or transformation is difficult to test because it is buried inside I/O code.

### When it may be unnecessary

A small command-line program that reads a value, performs a simple calculation, and prints a result may not need a formal core/shell architecture.

Introducing separate command types, effect enums, modules, and abstractions for a trivial operation can make the program harder to understand.

The goal is not to create two folders called `core` and `shell`.

The goal is to separate decisions from interactions with the environment when that separation provides meaningful benefits.

A functional core can exist inside a single module. An imperative shell can be a small function. Architecture should follow the complexity of the problem.

## 13. Common mistakes

### Mistake 1: Treating every function without I/O as a functional core

A function may avoid I/O but still depend on global mutable state or hidden environmental values.

Purity requires more than the absence of database calls.

### Mistake 2: Moving all business logic into the shell

The shell should coordinate external operations. It should not become the place where every business rule lives.

Otherwise, the original coupling problem remains.

### Mistake 3: Making the core aware of infrastructure

A core function that accepts a database connection or an HTTP client is no longer isolated from those implementation details.

Pass the information needed for the decision, not the infrastructure used to obtain it.

### Mistake 4: Assuming that returning effects executes them

An enum describing an effect is only a description.

The shell must still interpret and execute it, and handle failures.

### Mistake 5: Assuming that a successful transition means a successful operation

A calculated state is not necessarily persisted state.

The shell must handle transaction boundaries, concurrent changes, and persistence failures.

### Mistake 6: Forcing immutability everywhere

Rust's ownership model supports several approaches to state management. Returning new values is useful, but carefully scoped mutation is not inherently incompatible with a well-separated architecture.

Do not introduce expensive cloning just to imitate an immutable programming style.

### Mistake 7: Overengineering a small application

Not every function needs a command enum, effect interpreter, or separate architectural layer.

Use explicit boundaries when they make responsibilities easier to understand or change.

## 14. Exercises

1. **Split a file importer:** Design a file importer with separate parsing and persistence phases. Identify which operations belong in the functional core and which belong in the imperative shell.

2. **Return a new order state:** Write a pure transition function that receives an order and a command, validates the operation, and returns the resulting order state.

3. **Add I/O only in the shell:** Extend the importer so that the shell reads the file, passes its contents to the core, and persists the processed result.

4. **Test invalid transitions without a database:** Create tests for invalid order or account transitions. Ensure the tests do not require a database or network connection.

5. **Cache placement:** Explain whether a cache belongs in the functional core or the imperative shell. Consider the difference between deciding whether cached data is valid and actually reading or updating a cache.

6. **Inject time:** Design a subscription-expiration check that does not read the system clock directly. Explain how the shell supplies the current time.

7. **Represent requested effects:** Design an enum for the effects required after an order is approved. Explain how the shell would interpret each variant.

8. **Handle persistence failure:** Suppose the core calculates a valid new account state, but the database rejects the update. Explain why this is different from a domain validation error and how the shell should respond.

9. **Consider concurrency:** Two requests attempt to withdraw money from the same account. Explain why a pure withdrawal function alone cannot prevent a lost update when both requests operate on stale account state.

## Chapter summary

The Functional Core, Imperative Shell pattern separates decision-making from interaction with the outside world.

The **functional core** contains deterministic calculations, validation, business rules, and state transitions. It receives explicit inputs and returns results.

The **imperative shell** loads information, performs I/O, manages external resources, executes requested effects, and handles the operational consequences of those effects.

Rust's ownership and borrowing system helps express these boundaries without requiring a functional programming language or unnecessary copying.

The pattern improves testability, reasoning, and separation of concerns, but it does not eliminate infrastructure failures, concurrency problems, or the need for integration testing.

The central principle is:

**Let the core decide what should happen. Let the shell make it happen.**