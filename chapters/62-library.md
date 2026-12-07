# Chapter 62

# Case Study: Library Management

## Learning objectives
- model loans and reservations;
- enforce one-active-loan invariants;
- use repository and unit-of-work boundaries;
- design a facade for librarian operations;
- test due-date and overdue behavior.

## Requirements

Members borrow available books, no member borrows beyond its limit, renewals require no reservation, and overdue loans accumulate fines.

```rust
#[derive(Debug, Clone)]
struct BookCopy { id: u64, loaned_to: Option<u64>, due_day: Option<u32> }

#[derive(Debug)]
enum LoanError { Unavailable, MemberLimit, Reserved }

struct Library { copies: std::collections::HashMap<u64, BookCopy>, max_loans: u32 }

impl Library {
    fn borrow(&mut self, copy_id: u64, member_id: u64, day: u32) -> Result<(), LoanError> {
        let copy = self.copies.get_mut(&copy_id).ok_or(LoanError::Unavailable)?;
        if copy.loaned_to.is_some() { return Err(LoanError::Unavailable); }
        copy.loaned_to = Some(member_id); copy.due_day = Some(day + 14); Ok(())
    }
}
```

## Architecture

Repositories isolate storage. A unit of work coordinates loan and history updates. A facade exposes `borrow`, `return`, `reserve`, and `renew` operations. Fine calculation is a Strategy or pure domain function.

## Resources and errors

Database transactions ensure the copy and loan history update together. A missing copy is a domain error, while database outage is infrastructure error.

## Tests

Test unavailable, member limit, renewal, reservation blocking, and overdues. Use a memory repository first.

## Summary

The library is primarily state and invariant management with repository boundaries. It does not need a visitor or plugin framework.
