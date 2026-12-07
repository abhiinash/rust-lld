# Chapter 21

# Command: Turning Requests into Values

## Learning objectives
- represent operations as values;
- queue, log, undo, retry, and compose commands;
- use enums and closures for command dispatch;
- separate command ownership from execution;
- recognize actor-style and job-system relationships.

## The account operation that must be reversible

A banking UI enables deposit and withdrawal. Operations need to be recorded and, in one workflow, undone.

```rust
#[derive(Debug, Clone)]
enum Command { Deposit { account: u64, cents: u64 }, Withdraw { account: u64, cents: u64 } }

#[derive(Default)]
struct AccountState { cents: i64 }

impl Command {
    fn execute(&self, account: &mut AccountState) -> Result<(), &'static str> {
        match self {
            Command::Deposit { cents, .. } => account.cents = account.cents.checked_add(*cents as i64).ok_or("overflow")?,
            Command::Withdraw { cents, .. } => {
                let cents = *cents as i64;
                if account.cents < cents { return Err("insufficient funds"); }
                account.cents -= cents;
            }
        }
        Ok(())
    }
}

fn main() {
    let mut account = AccountState::default();
    let commands = [Command::Deposit { account: 1, cents: 5000 }, Command::Withdraw { account: 1, cents: 1250 }];
    for command in &commands { command.execute(&mut account).unwrap(); }
    println!("{} cents", account.cents);
}
```

The enum is a command record. Execution is a method or a separate executor. This separation allows logging and replay.

## Closure commands

```rust
struct Job { execute: Box<dyn FnOnce() + Send>, }

impl Job {
    fn run(self) { (self.execute)(); }
}

fn main() {
    let job = Job { execute: Box::new(|| println!("job complete")) };
    job.run();
}
```

Closures suit local queued operations. Enums are better for persisted commands, tests, and exhaustive handling.

## Undo

```rust
#[derive(Debug, Clone)]
struct Change { before: i64, after: i64 }

fn apply(balance: &mut i64, next: i64) -> Change {
    let change = Change { before: *balance, after: next };
    *balance = next;
    change
}

fn undo(balance: &mut i64, change: Change) { *balance = change.before; }
```

A command should capture enough state to roll back or generate an inverse. Distributed systems often use compensation rather than actual rollback.

## Trade-offs

- Enums are serializable and exhaustive.
- Closures are concise but opaque.
- Trait objects support plugin commands.
- Command logs need idempotency and schema evolution.

## Exercises
1. Add undo to a text editor command history.
2. Persist and replay JSON-like commands.
3. Implement a bounded job queue.
4. Retry only commands marked idempotent.
5. Compare enum commands and `FnOnce` closures.

## Chapter summary

Command turns an operation into a data or closure value. It supports queues, logging, undo, and retry. Rust often expresses commands as enums or closures rather than class hierarchies.

## Further reading
- Gang of Four Command.
- Actor design and jobs in later chapters.
