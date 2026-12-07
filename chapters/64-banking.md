# Chapter 64

# Case Study: Banking and Transactions

## Learning objectives
- establish account and transaction invariants;
- use immutable value objects and units;
- coordinate persistence and audit records;
- prevent double posting;
- define retry and compensation behavior.

## Domain

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Money(i64);
#[derive(Debug, Clone, PartialEq, Eq)]
struct TransactionId(u64);

#[derive(Debug)]
struct Account { id: u64, balance: Money }

#[derive(Debug, PartialEq, Eq)]
enum TransferError { InsufficientFunds, Duplicate, InvalidAmount }

fn withdraw(account: &mut Account, amount: Money, duplicate: bool) -> Result<TransactionId, TransferError> {
    if duplicate { return Err(TransferError::Duplicate); }
    if amount.0 <= 0 { return Err(TransferError::InvalidAmount); }
    if account.balance.0 < amount.0 { return Err(TransferError::InsufficientFunds); }
    account.balance.0 -= amount.0;
    Ok(TransactionId(42))
}
```

## Unit of work
nThe transaction, debit, credit, and audit record should share one database transaction or outbox. Idempotency keys prevent duplicate transfer posting.

## Invariants

- Money cannot represent an invalid currency.
- Balances must not become negative unless overdraft is an explicit policy.
- A transaction is posted once.
- Ledger rows must balance with entry and exit accounts.

## Tests

Test insufficient funds, duplicate ID, overflow, rollback, and audit completeness.

## Summary

Banking combines domain types, unit of work, and an outbox or transaction boundary. This is a case where infrastructure guarantees must not be implied by memory-only code.
