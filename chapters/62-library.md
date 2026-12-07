# Chapter 62

# Case Study: Library Management

## Project Overview

Design a library management system that allows members to borrow and return books, make reservations, renew loans, and track overdue fines.

The project focuses on managing relationships between library members, book titles, physical copies, loans, and reservations. The system should preserve the rules governing these relationships as books move between available, borrowed, and reserved states.

Begin with an in-memory implementation. Persistence and additional library operations can be introduced as extensions.

## Requirements

The system must support the following operations:

1. **Borrow a book:** Allow a member to borrow an available copy, provided they have not reached their borrowing limit.
2. **Return a book:** Complete an active loan and make the physical copy available again, subject to any pending reservation.
3. **Reserve a book:** Allow a member to reserve a book that is currently unavailable.
4. **Renew a loan:** Extend an existing loan when renewal conditions are satisfied.
5. **Calculate overdue fines:** Determine the fine associated with a loan returned after its due date.
6. **Track loan history:** Retain records of borrowing, returns, renewals, and relevant dates.

## Domain Rules and Constraints

The following rules must be enforced:

- A book title may have multiple physical copies.
- A physical copy can have at most one active loan.
- A member cannot exceed the maximum number of active loans.
- Only available copies can be borrowed.
- A loan must identify the member and physical copy involved.
- A loan cannot be returned or renewed if it is no longer active.
- A loan can only be renewed when no conflicting reservation exists.
- Overdue fines are calculated using the applicable due date and return date.
- Returning a book must update its availability and loan history consistently.
- A reservation must not be treated as a completed loan.

The borrowing limit should be configurable rather than permanently embedded in the borrowing operation.

## Features

### 1. Book and Copy Management

Represent book titles separately from their physical copies.

A title may have multiple copies, each with its own identifier and availability status. The system should support looking up a title and determining whether any of its copies can be borrowed.

### 2. Member Management

Each member should have a unique identifier and an active-loan count.

The system must enforce the borrowing limit whenever a member attempts to borrow another book.

### 3. Loan Management

Each loan should record:

- loan identifier;
- member identifier;
- physical copy identifier;
- borrowing date;
- due date;
- return date, when completed.

The initial loan period should be 14 days.

Renewal should extend the due date according to the library's loan policy, provided the book has no conflicting reservation.

### 4. Reservations

Members should be able to reserve unavailable titles.

A reservation should identify the member and the requested title. The system should prevent a loan renewal when a conflicting reservation exists.

Consider how reservations should be handled when a copy is returned and becomes available.

### 5. Overdue Fines

The system should calculate fines when a loan is overdue.

Keep the fine calculation independent of the loan-management operations so that the library can introduce different fine policies later.

The actual fine rate and any maximum fine should be configurable.

## Suggested Completion Checklist

- [ ] Represent book titles and physical copies separately.
- [ ] Model members and their borrowing limits.
- [ ] Create and track individual loans.
- [ ] Prevent a physical copy from having multiple active loans.
- [ ] Enforce member borrowing limits.
- [ ] Support returns and loan renewals.
- [ ] Support reservations.
- [ ] Prevent renewal when a conflicting reservation exists.
- [ ] Calculate overdue fines.
- [ ] Preserve loan history.
- [ ] Ensure related updates remain consistent when an operation fails.

## Testing Scenarios

At minimum, verify the following:

1. Borrowing an available copy succeeds.
2. Borrowing an unavailable copy fails.
3. A member cannot exceed the borrowing limit.
4. A member can borrow another copy when below the limit.
5. A loan can be renewed when no conflicting reservation exists.
6. Renewal is rejected when a conflicting reservation exists.
7. Returning a book completes its active loan.
8. An overdue loan produces the appropriate fine.
9. A book returned on or before its due date does not receive an overdue fine.
10. A completed loan cannot be returned or renewed again.
11. A failed operation does not leave copy availability, member loan counts, and loan history inconsistent.

Use controlled dates in tests rather than relying on the system clock.

## Hints and Further Reading

The following chapters cover concepts relevant to this project:

- **Chapter 11 — Builder:** Useful when constructing library entities with several required or optional fields.
- **Chapter 17 — Facade:** Relevant to exposing a simpler interface for librarian operations.
- **Chapter 27 — State:** Useful for reasoning about loan and copy lifecycle transitions.
- **Chapter 36 — Repository and Unit-of-Work Patterns:** Relevant to separating storage from domain operations and coordinating related updates.
- **Chapter 37 — Domain-Driven Design Fundamentals:** Useful for identifying domain entities, value objects, and invariants.
- **Chapter 41 — Error Handling as an Architectural Concern:** Relevant to distinguishing domain failures from storage failures.
- **Chapter 50 — Newtypes and Domain-Specific Types:** Useful for distinguishing identifiers such as `BookId`, `CopyId`, `MemberId`, and `LoanId`.

These chapters are references, not a required implementation recipe.

## Possible Extensions

Once the initial system works, consider adding:

- reservation queues and reservation expiration;
- multiple library branches;
- transferring copies between branches;
- different borrowing limits for different membership categories;
- different loan periods for different types of material;
- lost or damaged book handling;
- fine payment tracking;
- notifications for upcoming due dates and available reservations;
- persistent storage and concurrent librarian operations.

## Project Review

Before considering the project complete, review the following:

- Are book titles and physical copies modeled separately?
- Can the system prevent multiple active loans for the same copy?
- Are borrowing limits enforced consistently?
- Can reservations interfere with renewals correctly?
- Are loan records preserved after returns?
- Can fine policies change independently of loan management?
- Do related updates remain consistent when persistence is introduced?

## Summary

This project focuses on managing related domain entities and enforcing rules across their lifecycles. Borrowing, returning, renewing, reserving, and calculating fines should all preserve the library's core invariants.

The challenge is not to introduce as many design patterns as possible. It is to build a system in which the rules remain correct as the number of members, books, copies, and operations grows.