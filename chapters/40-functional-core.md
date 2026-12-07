# Chapter 40

# Functional Core and Imperative Shell

## Learning objectives
- keep decision logic pure;
- isolate I/O in an imperative shell;
- represent side effects explicitly;
- test domain transitions without infrastructure;
- compose programs that are easy to reason about.

## The report that cannot be unit tested

A report function reads files, calculates totals, writes output, and logs. Calculation and I/O should not share the same function.

```rust
#[derive(Clone)]
struct Transaction { amount_cents: i64 }

fn summarize(transactions: &[Transaction]) -> i64 {
    transactions.iter().map(|transaction| transaction.amount_cents).sum()
}

fn run() {
    let transactions = vec![Transaction { amount_cents: 100 }, Transaction { amount_cents: -25 }];
    let total = summarize(&transactions);
    println!("{}", total);
}

fn main() { run(); }
```

The shell reads input and prints output. The core computes a total.

## Pure state transitions

```rust
#[derive(Clone)]
struct Account { balance: i64 }

fn withdraw(account: &Account, amount: i64) -> Result<Account, &'static str> {
    if amount <= 0 || amount > account.balance { Err("invalid withdrawal") } else { Ok(Account { balance: account.balance - amount }) }
}
```

Pure transitions return new state or errors. The shell decides whether to persist the new state.

## Trade-offs

- Pure code is easier to test and parallelize.
- Copying large structures can cost memory.
- I/O still needs explicit ordering and failure handling.
- Not every Rust component can be pure.

## Exercises
1. Split a file importer into parse and persist phases.
2. Return a new order state from a pure transition.
3. Add I/O only in the shell.
4. Test invalid transitions without a database.
5. Explain whether a cache belongs in core or shell.

## Chapter summary

The functional core contains deterministic decisions and state transitions. The imperative shell loads state, performs I/O, and applies results. Rust ownership makes pure state transitions explicit without requiring a functional language.
