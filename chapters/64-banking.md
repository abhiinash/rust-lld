# Chapter 64

# Case Study: Banking and Transactions

## Project Overview

Design a simple banking system that manages accounts, balances, deposits, withdrawals, and transfers between accounts.

The primary challenge is maintaining financial correctness. Every operation that changes an account balance must preserve the system's invariants, even when an operation fails, is retried, or is submitted more than once.

Start with a single-currency banking system. Multi-currency support can be explored as an extension.

## Requirements

The system must support the following operations:

1. **Account creation:** Create accounts with unique identifiers and an initial balance.
2. **Deposit:** Add money to an account.
3. **Withdrawal:** Remove money from an account, subject to its balance and overdraft policy.
4. **Transfer:** Move money between two accounts.
5. **Transaction history:** Record deposits, withdrawals, and transfers.
6. **Balance lookup:** Retrieve the current balance of an account.
7. **Audit records:** Maintain a record of financial operations and their outcomes.

Every financial operation should have a unique transaction identifier.

## Domain Rules and Constraints

The following invariants must be enforced:

- Monetary values must use an exact representation, not floating-point arithmetic.
- Account balances must not become negative unless overdrafts are explicitly supported.
- Deposits and withdrawals must use positive amounts.
- A transfer must debit the source account and credit the destination account by the same amount.
- A transfer must not create or destroy money.
- A transaction must not be posted more than once.
- A failed transfer must not leave only one side of the transfer applied.
- Transaction history must accurately reflect completed financial operations.
- Account and transaction identifiers must be unique.
- Arithmetic overflow must be handled explicitly.

Consider how these rules should behave when an operation fails halfway through execution.

## Features

### 1. Account Management

Each account should have:

- a unique account identifier;
- an account holder or owner reference;
- a current balance;
- an account status.

Support basic account operations while preventing invalid changes to account balances.

### 2. Monetary Values

Represent monetary amounts using an integer-based representation, such as minor currency units.

The initial implementation can use a single currency. However, the domain model should make it clear that monetary amounts have a currency, especially if multi-currency support is introduced later.

### 3. Transaction Management

Each transaction should record:

- transaction identifier;
- transaction type;
- affected account or accounts;
- amount;
- timestamp;
- transaction status.

Transfers should be represented clearly enough to identify both the source and destination accounts.

### 4. Transfer Processing

A transfer should debit one account and credit another.

Both changes must succeed together. If either operation fails, the system must not leave the accounts in a partially updated state.

Consider how this guarantee differs between an in-memory implementation and a persistent database-backed implementation.

### 5. Duplicate Prevention

The system should support idempotent transaction requests.

If a client retries a request because it did not receive the original response, the same request must not post the transaction a second time.

Use an idempotency key or equivalent transaction identity to distinguish retries from new operations.

### 6. Audit and Failure Recovery

Financial operations should leave an auditable record.

Define how the system handles:

- insufficient funds;
- invalid amounts;
- duplicate requests;
- arithmetic overflow;
- persistence failures;
- failures during transfer processing;
- retries after an uncertain transaction outcome.

If an operation involves multiple independent systems, distinguish atomic database transactions from compensation or recovery procedures. Do not assume that a database transaction can roll back an external operation.

## Suggested Completion Checklist

- [ ] Model accounts, monetary values, and transactions.
- [ ] Use distinct identifiers for accounts and transactions.
- [ ] Implement deposits and withdrawals.
- [ ] Implement transfers between accounts.
- [ ] Enforce balance and amount invariants.
- [ ] Prevent duplicate transaction posting.
- [ ] Preserve transaction history.
- [ ] Maintain complete audit records.
- [ ] Handle arithmetic overflow.
- [ ] Ensure failed transfers cannot leave partial account updates.
- [ ] Define retry and recovery behaviour.
- [ ] Test transaction consistency and failure scenarios.

## Testing Scenarios

At minimum, verify the following:

1. A valid deposit increases the account balance correctly.
2. A valid withdrawal decreases the balance correctly.
3. A withdrawal exceeding the available balance is rejected when overdrafts are disabled.
4. Invalid or non-positive amounts are rejected.
5. A successful transfer debits and credits the correct accounts.
6. A failed transfer does not leave only one account updated.
7. Repeating the same transaction request does not post it twice.
8. Arithmetic overflow is handled safely.
9. Transaction history accurately represents completed operations.
10. Audit records remain consistent with transaction outcomes.
11. Persistence failures do not silently produce inconsistent account balances.

## Hints and Further Reading

The following chapters cover concepts relevant to this project:

- **Chapter 36 — Repository and Unit-of-Work Patterns:** Relevant to coordinating account updates, transaction records, and persistence.
- **Chapter 37 — Domain-Driven Design Fundamentals:** Useful for identifying financial entities, value objects, and domain invariants.
- **Chapter 41 — Error Handling as an Architectural Concern:** Relevant to representing insufficient funds, duplicate requests, and infrastructure failures.
- **Chapter 50 — Newtypes and Domain-Specific Types:** Useful for distinguishing account identifiers, transaction identifiers, and monetary values.
- **Chapter 56 — Atomic Operations and Synchronization Trade-offs:** Relevant to concurrent account updates and synchronization.
- **Chapter 57 — Async Traits and Component Architecture:** Useful if account operations eventually depend on asynchronous storage or external services.

These chapters provide relevant concepts, but the architecture and implementation choices are yours.

## Possible Extensions

Once the initial system works, consider adding:

- overdraft policies;
- multiple currencies and exchange rates;
- account freezing and closure;
- transaction limits;
- scheduled transfers;
- recurring payments;
- concurrent transfers;
- persistent transaction ledgers;
- external payment integrations;
- reconciliation and recovery after service failures.

## Project Review

Before considering the project complete, review the following:

- Can any operation create or destroy money unintentionally?
- Can a transfer leave accounts partially updated?
- Can a transaction be posted twice?
- Are monetary values and identifiers represented safely?
- Can the system distinguish a failed request from an uncertain outcome?
- Are audit records consistent with financial transactions?
- Are guarantees provided by the application clearly distinguished from guarantees provided by the database or external services?

## Summary

This project focuses on financial invariants, transaction integrity, and reliable state changes.

Deposits, withdrawals, and transfers may appear simple, but their correctness depends on handling failures, retries, concurrent operations, and persistent records carefully. A banking system must preserve financial consistency as a fundamental requirement, not treat it as an implementation detail.