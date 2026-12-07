# Chapter 21

# Command: Turning Requests into Values

## Learning objectives

By the end of this chapter, you should be able to:

- Represent an operation as a value rather than executing it immediately.
- Separate command description from command execution.
- Use enums, structs, closures, and trait objects to represent commands.
- Queue, log, replay, and compose operations.
- Understand how command history enables undo and compensation.
- Recognise the difference between a command, an event, and a query.
- Design command execution around ownership, errors, and side effects.
- Understand why retries and persistence require additional guarantees.

## 1. The problem: an operation that needs to outlive the function call

Imagine a banking application with two operations:

- Deposit money into an account.
- Withdraw money from an account.

A simple implementation might execute each operation immediately:

```rust
fn deposit(balance: &mut i64, cents: i64) {
    *balance += cents;
}

fn withdraw(balance: &mut i64, cents: i64) -> Result<(), &'static str> {
    if *balance < cents {
        return Err("insufficient funds");
    }

    *balance -= cents;
    Ok(())
}
```

For a small application, this may be sufficient.

But now imagine the application needs more capabilities:

- Store a history of operations.
- Allow users to undo an operation.
- Queue operations for background execution.
- Retry failed operations.
- Send operations to another process.
- Persist operations so they can be recovered after a restart.
- Record who initiated an operation and when.

The functions above execute operations, but they do not represent those operations as independent values.

Once a function finishes, the application does not automatically retain a structured description of what happened or what was requested.

We need to separate two things:

1. **What operation should happen?**
2. **How should that operation be executed?**

This is the design pressure behind the Command pattern.

## 2. What is the Command pattern?

Command is a behavioural design pattern that encapsulates a request or operation as an object or value.

Instead of immediately calling a function to perform an operation, the application creates a representation of that operation and passes it to another component.

Conceptually:

```text
Without Command:

Caller
  |
  v
Function
  |
  v
Operation executes immediately


With Command:

Caller
  |
  v
Command value
  |
  +------> Store
  |
  +------> Queue
  |
  +------> Log
  |
  +------> Executor
              |
              v
          Operation
```

The command describes an operation. An executor interprets that description and performs the actual work.

For example:

```rust
Command::Deposit {
    account: 1,
    cents: 5_000,
}
```

This value describes a deposit. Creating it does not deposit anything.

The operation happens only when some component executes the command.

That distinction is fundamental.

A command can exist without being executed. It can be stored, inspected, transferred, validated, or discarded.

## 3. Representing commands with enums

Rust enums are particularly useful when the possible operations form a known, finite set.

Let's represent our account operations:

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
enum Command {
    Deposit {
        account: u64,
        cents: u64,
    },
    Withdraw {
        account: u64,
        cents: u64,
    },
}
```

The enum has two variants:

- `Deposit` describes a deposit operation.
- `Withdraw` describes a withdrawal operation.

Each variant contains the information required to describe its operation.

This is a form of structured data modelling.

Instead of passing loosely related arguments around, the application has a single type that describes the supported operations.

The compiler also helps enforce the set of possible commands. If another operation is introduced, such as `Transfer`, code that matches on `Command` can be checked for missing cases.

### Why use an enum instead of separate functions?

Consider:

```rust
deposit(&mut account, 5_000);
withdraw(&mut account, 1_250)?;
```

These calls are direct instructions to execute operations.

Now compare them with:

```rust
let deposit = Command::Deposit {
    account: 1,
    cents: 5_000,
};

let withdrawal = Command::Withdraw {
    account: 1,
    cents: 1_250,
};
```

The second version creates values.

The application can now collect them:

```rust
let commands = vec![
    deposit,
    withdrawal,
];
```

The operations can be executed later, in a different component, or in a different order.

That is the practical advantage of turning an operation into data.

## 4. Separating command description from execution

A command should describe what needs to happen. An executor should own the responsibility of performing it.

The original example places an `execute` method directly on the command enum. That is a perfectly valid design for a small, self-contained command model.

However, separating the executor becomes useful when commands operate on shared application state or external resources.

Let's build a small account system.

### Account state

```rust
use std::collections::HashMap;

#[derive(Debug, Default)]
struct AccountState {
    accounts: HashMap<u64, u64>,
}
```

Each account is identified by an ID and stores its balance in cents.

We use `u64` because balances cannot be negative in this simplified model.

### Command definition

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
enum Command {
    Deposit {
        account: u64,
        cents: u64,
    },
    Withdraw {
        account: u64,
        cents: u64,
    },
}
```

### Command errors

```rust
#[derive(Debug, PartialEq, Eq)]
enum CommandError {
    AccountNotFound,
    InsufficientFunds,
    BalanceOverflow,
    AmountTooLarge,
}
```

These errors represent different failure conditions.

Using an enum instead of arbitrary strings gives the application a stable set of error cases to handle.

### Executor

```rust
impl AccountState {
    fn execute(
        &mut self,
        command: &Command,
    ) -> Result<(), CommandError> {
        match command {
            Command::Deposit { account, cents } => {
                let balance = self.accounts
                    .get_mut(account)
                    .ok_or(CommandError::AccountNotFound)?;

                *balance = balance
                    .checked_add(*cents)
                    .ok_or(CommandError::BalanceOverflow)?;

                Ok(())
            }

            Command::Withdraw { account, cents } => {
                let balance = self.accounts
                    .get_mut(account)
                    .ok_or(CommandError::AccountNotFound)?;

                if *balance < *cents {
                    return Err(CommandError::InsufficientFunds);
                }

                *balance -= *cents;

                Ok(())
            }
        }
    }
}
```

Notice the separation:

- `Command` describes an operation.
- `AccountState` contains the state being modified.
- `execute` interprets the command and applies its effects.

The command does not need to know how account storage works.

The executor does not need to know where the command originated.

This separation becomes increasingly useful as the system grows.

### Executing commands

```rust
fn main() {
    let mut state = AccountState::default();

    state.accounts.insert(1, 0);

    let commands = [
        Command::Deposit {
            account: 1,
            cents: 5_000,
        },
        Command::Withdraw {
            account: 1,
            cents: 1_250,
        },
    ];

    for command in &commands {
        state.execute(command).unwrap();
    }

    println!("{:?}", state.accounts);
}
```

The first command deposits 5,000 cents.

The second withdraws 1,250 cents.

The resulting balance is 3,750 cents.

The command values can be inspected before execution, stored in a collection, or passed to another component.

### A note about atomicity

The example uses checked arithmetic and returns errors rather than allowing integer overflow.

However, a real banking system requires substantially more than this.

It needs transactional guarantees, concurrency control, durable records, authorisation, and protection against duplicate execution.

A command representation does not automatically provide those guarantees. It only provides a structured way to describe an operation.

## 5. The executor and the invoker

The Command pattern is often described using four roles.

| Role | Responsibility |
|---|---|
| Command | Describes an operation |
| Concrete command | Represents a particular operation |
| Invoker | Decides when to execute a command |
| Receiver | Performs the actual work |

In our example:

- `Command` is the command representation.
- `AccountState::execute` is the execution mechanism.
- A user interface or job queue could act as the invoker.
- `AccountState` is also the receiver because it owns the state being modified.

These roles are conceptual. Rust does not require four separate structs or traits.

For a small application, an enum and one executor may be enough.

For a larger system, the invoker, command representation, and receiver may be separate components.

The important design decision is to keep the operation's description separate from the component that performs its effects.

## 6. Command history: recording operations

Once operations are represented as values, storing a history becomes straightforward.

```rust
let history: Vec<Command> = vec![
    Command::Deposit {
        account: 1,
        cents: 5_000,
    },
    Command::Withdraw {
        account: 1,
        cents: 1_250,
    },
];
```

The history contains the operations that were requested.

This can be useful for:

- Auditing.
- Debugging.
- Replaying operations.
- Undo functionality.
- Reconstructing application state.

But there is an important distinction:

**A list of commands is not automatically a reliable audit log.**

A command history might contain operations that were requested but never executed successfully.

If the application needs to record completed operations, it should record execution outcomes separately.

For example:

```rust
#[derive(Debug)]
struct ExecutionRecord {
    command: Command,
    successful: bool,
}
```

A production record would usually need more information:

- A unique command identifier.
- The time the command was received.
- The time execution completed.
- The initiating user or service.
- The execution result.
- A correlation identifier for related operations.

The exact fields depend on the system's requirements.

## 7. Undo: reversing an operation

One of the most recognisable uses of Command is undo functionality.

Consider a text editor.

A user performs these operations:

```text
Type "Hello"
Delete "o"
Insert "!"
```

The editor should be able to reverse the most recent operation.

The key question is:

**What information must a command retain so that its effects can be reversed?**

A simple approach is to store the state before and after an operation.

```rust
#[derive(Debug, Clone)]
struct Change {
    before: i64,
    after: i64,
}
```

Applying a change:

```rust
fn apply(balance: &mut i64, next: i64) -> Change {
    let change = Change {
        before: *balance,
        after: next,
    };

    *balance = next;

    change
}
```

Undoing it:

```rust
fn undo(balance: &mut i64, change: Change) {
    *balance = change.before;
}
```

Example:

```rust
fn main() {
    let mut balance = 1_000;

    let change = apply(&mut balance, 1_500);

    println!("After: {balance}");

    undo(&mut balance, change);

    println!("Before: {balance}");
}
```

The balance changes from 1,000 to 1,500 and then returns to 1,000.

This works for a simple, isolated state change.

However, it has an important limitation.

### Undo must account for intervening changes

Imagine:

1. The balance is 1,000.
2. Command A changes it to 1,500.
3. Command B changes it to 2,000.
4. Command A is undone using its original snapshot.

Blindly restoring Command A's `before` value would change the balance to 1,000, accidentally erasing Command B's work.

That is not a correct undo operation.

A real undo system needs to account for the relationship between operations.

Possible approaches include:

- Undoing commands strictly in reverse execution order.
- Storing inverse operations rather than full snapshots.
- Using version numbers to detect conflicting changes.
- Recording enough contextual information to validate an undo.
- Applying a compensating operation instead of restoring an old state.

For a text editor with a linear undo stack, reversing operations in last-in-first-out order is often appropriate.

For concurrent or distributed systems, the problem is considerably more complicated.

## 8. Inverse commands versus snapshots

There are two common ways to represent undo information.

### 8.1 Store the previous state

The command records enough information to restore the earlier state.

```rust
struct Change {
    before: i64,
    after: i64,
}
```

This is simple for small, isolated values.

However, storing complete snapshots can become expensive for large objects.

It can also overwrite changes made after the snapshot was captured.

### 8.2 Generate an inverse operation

Instead of storing the previous state, the command produces another command that reverses its effect.

For example:

```rust
#[derive(Debug, Clone)]
enum BalanceCommand {
    Deposit(u64),
    Withdraw(u64),
}
```

An inverse operation might be:

```text
Deposit(500)  -> Withdraw(500)
Withdraw(500) -> Deposit(500)
```

This is compact, but it is not universally safe.

A withdrawal may have succeeded only because sufficient funds were available at the time. A later deposit or withdrawal can change the conditions under which the inverse operation is valid.

An inverse command is not guaranteed to restore the exact previous state in every system.

### Choosing between them

| Approach | Useful when | Main limitation |
|---|---|---|
| Previous-state snapshot | State is small and isolated | Can overwrite intervening changes |
| Inverse command | Operations have clear reversible counterparts | Inverse may no longer be valid |
| Versioned change | Concurrent modifications are possible | Requires conflict handling |
| Compensating operation | Effects cannot be literally rolled back | Compensation may not restore the original world |

Undo is therefore a property of the operation's semantics, not something automatically provided by storing commands.

## 9. Distributed systems: compensation instead of rollback

In a local program, reversing a state change may be straightforward.

In a distributed application, an operation may affect multiple independent services.

Consider an online purchase:

1. Reserve an item in inventory.
2. Charge a payment method.
3. Arrange delivery.

Suppose the payment succeeds but delivery scheduling fails.

The application cannot simply rewind time and erase the payment transaction.

Instead, it may issue a compensating operation:

```text
Reserve inventory
       |
       v
Charge payment
       |
       v
Delivery scheduling fails
       |
       v
Issue refund
       |
       v
Release inventory
```

The refund is a new operation. It is not the same as pretending the original payment never happened.

This is an important idea in distributed transaction design.

A sequence of operations with compensating actions is commonly associated with the **Saga pattern**.

Command representations can help model those operations, but Command itself does not implement distributed rollback or guarantee that compensation succeeds.

This distinction matters whenever an operation crosses a network or interacts with an external service.

## 10. Closure-based commands

An enum is a good representation when the possible operations are known.

But sometimes we need to queue arbitrary local operations without defining a new enum variant for each one.

Rust closures provide another representation.

Consider:

```rust
struct Job {
    execute: Box<dyn FnOnce() + Send>,
}

impl Job {
    fn run(self) {
        (self.execute)();
    }
}
```

We can create a job:

```rust
fn main() {
    let job = Job {
        execute: Box::new(|| {
            println!("job complete");
        }),
    };

    job.run();
}
```

The closure represents an operation that can be executed later.

The `Job` owns the closure, and `run` consumes the job.

### Why `FnOnce`?

Rust has three main closure traits:

- `Fn`: can be called through a shared reference.
- `FnMut`: can be called through a mutable reference.
- `FnOnce`: can be called by value and may consume captured values.

`FnOnce` is appropriate for a job that should execute once.

For example:

```rust
let message = String::from("background task");

let job = Job {
    execute: Box::new(move || {
        println!("{message}");
    }),
};
```

The `move` keyword transfers ownership of `message` into the closure.

When the job runs, the closure can use that captured value.

After execution, the job is consumed. This naturally expresses one-shot execution.

### Why closures are not always suitable

A closure is convenient for local execution, but it is not necessarily a good representation for persistent commands.

Consider:

```rust
Box::new(|| println!("send payment"))
```

The application cannot easily inspect this closure and determine:

- What operation it represents.
- Which account it targets.
- How much money it intends to transfer.
- How to serialise it.
- How to validate it before execution.

The closure is executable behaviour, not a structured description of the operation.

That distinction is important.

Use closures when you need to package local behaviour. Use explicit command data when you need to inspect, persist, transmit, or reason about operations.

## 11. Commands as trait objects

Enums are excellent when the set of command types is closed.

But what if an application supports extensions that introduce new commands?

A trait can provide a common interface:

```rust
trait ExecutableCommand {
    fn execute(&self) -> Result<(), String>;
}
```

A concrete command implements it:

```rust
struct PrintCommand {
    message: String,
}

impl ExecutableCommand for PrintCommand {
    fn execute(&self) -> Result<(), String> {
        println!("{}", self.message);
        Ok(())
    }
}
```

The application can store different implementations behind trait objects:

```rust
let commands: Vec<Box<dyn ExecutableCommand>> = vec![
    Box::new(PrintCommand {
        message: "first task".to_owned(),
    }),
    Box::new(PrintCommand {
        message: "second task".to_owned(),
    }),
];
```

And execute them:

```rust
for command in &commands {
    command.execute().unwrap();
}
```

This provides an open set of command implementations.

However, the example has a limitation: `execute(&self)` permits repeated execution. A real command interface should deliberately decide whether execution is repeatable, one-shot, or stateful.

It also does not provide a structured way to serialise or inspect the command.

Trait objects are useful when behaviour needs to vary dynamically. They are not automatically the best representation for commands that must be persisted or audited.

## 12. Queueing commands

One of the most useful consequences of representing operations as values is that they can be queued.

A queue separates the component that creates work from the component that performs it.

Conceptually:

```text
Producer
   |
   v
Create Command
   |
   v
Job Queue
   |
   v
Worker
   |
   v
Execute Command
```

For example, a web server might receive a request to generate a large report.

Instead of generating the report during the HTTP request, it can create a command:

```rust
enum ReportCommand {
    Generate {
        report_id: u64,
        requested_by: u64,
    },
}
```

The command can be placed into a queue.

A background worker later retrieves it and performs the work.

This gives the application several advantages:

- The web request does not need to perform the entire operation.
- Workers can process tasks independently.
- Work can be distributed across multiple processes.
- The queue can provide buffering when incoming work exceeds processing capacity.
- Failed jobs can be recorded and handled separately.

However, queueing introduces additional concerns.

### Queue design considerations

**Ownership:** Who owns a command while it waits in the queue?

**Concurrency:** Can multiple workers process commands simultaneously?

**Ordering:** Must commands execute in the same order they were created?

**Failure:** What happens if a worker crashes during execution?

**Durability:** Does the queue survive a process restart?

**Backpressure:** What happens when the queue fills faster than workers can process it?

A `VecDeque<Command>` might be sufficient for a small in-memory application. A production distributed system may need a durable message broker or database-backed queue.

The Command pattern provides a useful representation for queued work. It does not solve queue reliability by itself.

## 13. Retrying commands and idempotency

Suppose a worker sends a payment request to an external service.

The service processes the payment, but the network connection fails before the worker receives the response.

The worker does not know whether the payment succeeded.

Should it retry?

A naive retry could charge the customer twice.

This is where idempotency becomes important.

An operation is idempotent when repeating it with the same effective input does not produce additional effects beyond the first successful application.

For example, setting a configuration value to `enabled` is naturally idempotent:

```text
Set enabled = true
Set enabled = true
Set enabled = true
```

The final state remains the same.

But this operation is not naturally idempotent:

```text
Add 500 cents to account balance
```

Executing it three times adds 1,500 cents, not 500.

### Idempotency keys

A system can assign a unique identifier to a command:

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct CommandEnvelope {
    command_id: u128,
    command: Command,
}
```

The executor or receiving service can record processed command IDs.

If the same command arrives again, the system can recognise that it has already been processed.

This is only a simplified model. A reliable implementation must atomically coordinate recording the command ID with applying the operation.

Otherwise, a crash between those two actions can still produce duplicate effects.

The important lesson is:

**Retrying a command safely requires knowledge of its side effects and execution guarantees.**

Do not assume that every command can be retried.

## 14. Persisting and replaying commands

Because commands can be represented as structured data, they can be serialised.

For example, a deposit command could be represented conceptually as:

```json
{
  "type": "deposit",
  "account": 1,
  "cents": 5000
}
```

A command can be written to a file or database and reconstructed later.

This enables replay.

Imagine an application starts with an empty state and has a sequence of persisted commands:

```text
Deposit 5000
Withdraw 1250
Deposit 3000
```

The application can execute them in sequence to reconstruct the state.

This is useful in event-sourced or log-based architectures, but there is an important distinction.

### Command log versus event log

A command represents an intention:

```text
Withdraw 1250 from account 1
```

An event represents something that has happened:

```text
1250 was withdrawn from account 1
```

These are not interchangeable.

A command can fail. An event normally records a fact that has already occurred.

For example:

```text
Command:
Withdraw 1250
       |
       v
Validation
       |
       v
Execution
       |
       v
Event:
WithdrawalCompleted 1250
```

A system might store both the command and its result, but an event log should not treat an unexecuted request as a completed fact.

This distinction becomes especially important when building event-driven systems. Chapter 32 explores event-driven architecture in more detail.

### Schema evolution

Persisted commands introduce another problem.

Suppose version one of an application supports:

```rust
enum Command {
    Deposit {
        account: u64,
        cents: u64,
    },
}
```

Later, version two introduces currency information.

Old persisted commands may no longer match the new structure.

A persistent command format therefore needs a versioning strategy.

Possible approaches include:

- Explicit schema versions.
- Stable serialisation formats.
- Migration functions.
- Backward-compatible field additions.
- Rejecting unsupported historical versions with a clear error.

Persistence turns command design into a data compatibility problem, not merely an execution problem.

## 15. Command versus Strategy

Command and Strategy can look similar because both may use traits, enums, or closures to represent behaviour.

Their intentions are different.

### Strategy

Strategy represents an interchangeable algorithm or policy.

For example:

```text
Payment Calculation
       |
       v
Selected Pricing Strategy
       |
       v
Calculated Result
```

The application chooses a rule for performing a calculation.

### Command

Command represents an operation that should be performed.

```text
User Action
     |
     v
Command Value
     |
     v
Executor
     |
     v
State Change
```

The application can store, queue, execute, or record that operation.

A useful distinction:

- Strategy answers: **How should this task be performed?**
- Command answers: **What operation should be performed?**

A command may internally use a strategy to decide how its operation is carried out.

The patterns can therefore coexist.

## 16. Command versus Chain of Responsibility

Chapter 20 introduced Chain of Responsibility.

Both patterns involve requests, but they solve different problems.

| Chain of Responsibility | Command |
|---|---|
| Passes a request through handlers | Represents an operation as a value |
| Focuses on finding a handler | Focuses on describing and executing an operation |
| Handler may handle, continue, or reject | Command is executed by an executor |
| Useful for request routing and processing | Useful for queues, history, logging, and undo |

For example, an HTTP request may pass through authentication and rate-limiting handlers before reaching a route.

The route could then create a command representing a payment operation.

The chain decides how the incoming request is processed. The command represents the operation that should happen.

## 17. Common mistakes

### 17.1 Treating a command as an ordinary function call

If a command is executed immediately and discarded, it may provide little benefit over a direct function call.

The pattern becomes valuable when the operation needs to exist independently of its execution.

### 17.2 Putting all execution logic inside command values

A command should not necessarily own the entire application or database.

Separating command data from execution can make the design easier to test and maintain.

For small self-contained operations, methods on the command type are still perfectly reasonable.

### 17.3 Assuming command history means undo is automatic

Recording a command does not automatically tell the application how to reverse it.

Undo requires explicit knowledge of the operation's effects.

### 17.4 Retrying every failed command

Some commands are safe to retry. Others may duplicate side effects.

Retry policy must account for idempotency and the possibility that an operation succeeded even when its response was lost.

### 17.5 Confusing commands with events

A command expresses an intention.

An event records a fact.

A requested payment is not the same thing as a completed payment.

### 17.6 Using closures for everything

Closures are convenient for local executable behaviour, but they are difficult to inspect, persist, and serialise.

Use structured command data when the operation must be understood outside the current process.

### 17.7 Ignoring resource ownership

A queued command may capture files, sockets, database connections, or other resources.

The lifetime of those resources must be considered.

A command that remains queued for a long time should not casually hold resources that cannot safely remain alive.

## 18. When should you use Command?

Use Command when:

- Operations need to be queued or scheduled.
- You need an operation history.
- You want to implement undo or compensation.
- Operations must be logged or audited.
- A producer should be separated from the component executing its work.
- Commands need to be transmitted or persisted.
- You need a common representation for different operations.

Avoid it when:

- An operation is simple and always executes immediately.
- There is no need to store, inspect, schedule, or transfer it.
- A direct function call communicates the design more clearly.
- The command abstraction adds more machinery than the problem requires.

The pattern is not an instruction to turn every function into a command.

It is a way to make operations first-class values when the application benefits from treating them independently of execution.

## 19. Exercises

### Exercise 1 — Implement an undoable text editor

Create commands for:

- Inserting text.
- Deleting text.
- Replacing text.

Store enough information to reverse each operation.

Implement an undo stack and verify that operations are reversed in the correct order.

### Exercise 2 — Persist commands

Represent a set of commands using a serialisable format such as JSON.

Store them in a file and reconstruct the commands when the application starts.

Consider how you would handle an unsupported command version.

### Exercise 3 — Build a bounded job queue

Create a queue that accepts commands until a fixed capacity is reached.

Implement a worker that removes and executes queued commands.

Consider what should happen when the queue is full.

### Exercise 4 — Implement command identifiers

Add a unique ID to every command.

Maintain a record of processed IDs and prevent the same command from being applied more than once.

Think carefully about how the ID record and the actual state change should be committed together.

### Exercise 5 — Retry only idempotent commands

Introduce a command property that describes whether an operation is safe to retry.

Implement a retry policy that refuses to retry commands that are not marked as idempotent.

Explain why a boolean flag alone cannot guarantee that an operation is truly idempotent.

### Exercise 6 — Compare enum and closure commands

Implement the same small job system using:

1. An enum containing different job types.
2. A `Box<dyn FnOnce() + Send>` closure.

Compare their ability to:

- Inspect commands.
- Store commands.
- Serialise commands.
- Add new command types.
- Execute one-shot work.

### Exercise 7 — Separate command and event

Create a payment command and a corresponding payment-completed event.

Make the executor produce the event only after the operation succeeds.

Explain why the command should not itself be treated as proof of a completed payment.

## Chapter summary

The Command pattern turns an operation into a value.

Instead of immediately executing an operation, the application creates a representation of it and gives that representation to an executor.

Rust provides several ways to model commands:

- **Enums** are useful for a closed set of known operations.
- **Closures** are useful for local executable tasks.
- **Trait objects** support dynamically supplied command implementations.
- **Structs** can hold command metadata, identifiers, and execution information.

Command values make it possible to queue, log, persist, replay, and inspect operations.

They also provide a foundation for undo systems, but reversing an operation requires explicit knowledge of its effects. In distributed systems, compensation may be more appropriate than literal rollback.

Most importantly, commands must be designed around their execution semantics. Ownership, side effects, retries, idempotency, persistence, and failure handling are not optional details once operations outlive the function call that created them.

**Command separates the description of an operation from the execution of that operation, allowing the application to decide not only what should happen, but also when, where, and under what conditions it should happen.**

## Further reading

- Gang of Four — *Design Patterns: Elements of Reusable Object-Oriented Software*, Command.
- Rust documentation — Closures and closure traits (`Fn`, `FnMut`, and `FnOnce`).
- Rust documentation — Enums and pattern matching.
- Chapter 32 — Event-Driven Architecture.
- Chapter 33 — Message Passing and Actor-Based Design.
- Chapter 35 — Middleware and Pipelines.