# Chapter 61

# Project 1: Parking Lot Management

## Project Overview

Design a parking lot management system that assigns parking spots to vehicles, tracks parking sessions, and calculates fees when vehicles leave.

The goal is to build a system around a small but meaningful domain: vehicles, parking spots, tickets, occupancy, and pricing. The project provides an opportunity to apply domain modeling, state management, invariants, and interchangeable policies without prescribing a particular architecture or implementation.

Start with an in-memory version. Persistence, multiple entrances, and other operational features can be considered as extensions.

## Requirements

The system must support the following operations:

1. **Vehicle entry:** Accept a vehicle and assign it a compatible, available parking spot.
2. **Ticket issuance:** Issue a unique ticket containing enough information to identify the parking session.
3. **Occupancy tracking:** Keep track of occupied and available spots.
4. **Vehicle exit:** Accept a valid ticket, close the corresponding parking session, and release its spot.
5. **Fee calculation:** Calculate the parking fee using the duration of the session and the applicable pricing policy.

## Domain Rules and Constraints

The following rules must remain true throughout the system's operation:

- A parking spot can be occupied by at most one vehicle.
- A vehicle must not occupy multiple spots through the same parking session.
- A vehicle can only be assigned to a compatible spot.
- An occupied spot cannot be assigned to another vehicle.
- Every active parking session must correspond to an occupied spot.
- A ticket must identify the parking session for which it was issued.
- A ticket cannot be used to exit more than once.
- An invalid ticket must not release a parking spot.
- Exit time cannot precede entry time.
- A completed parking session must not remain marked as active.

Consider how these rules should behave when an operation fails. For example, a failed ticket validation must not accidentally release a spot.

## Features

### 1. Parking Spot Management

Support at least two spot categories:

- **Compact:** Intended for smaller vehicles.
- **Large:** Intended for larger vehicles.

The system should be able to report available capacity and identify whether a compatible spot is available.

### 2. Ticket and Session Management

Each vehicle entering the parking lot receives a unique ticket.

The system must retain the information needed to:
- identify the assigned spot;
- determine when the vehicle entered;
- determine whether the session is still active;
- calculate the final parking fee.

A completed session should retain enough information for a receipt or historical record, even after its spot becomes available again.

### 3. Pricing

The initial pricing policy should charge by parking duration, with different rates for compact and large vehicles.

For the initial version, use these example rates:

| Vehicle category | Rate per hour |
|---|---:|
| Compact | 500 |
| Large | 800 |

Partial hours are rounded up to the next hour. A vehicle parked for any positive duration within an hour is charged for that hour.

Keep the pricing rules sufficiently independent that another policy could be introduced later, such as flat-rate pricing, daily pricing, or peak-hour pricing.

### 4. Error Handling

The system should handle expected failures explicitly, including:

- no compatible spot available;
- invalid or unknown ticket;
- ticket already used;
- invalid parking duration;
- pricing calculation overflow, if applicable.

An unsuccessful operation must not leave occupancy and session information inconsistent.

## Suggested Completion Checklist

- [ ] Model vehicles, parking spots, tickets, and parking sessions.
- [ ] Support compact and large parking spots.
- [ ] Allocate only compatible, available spots.
- [ ] Issue unique tickets.
- [ ] Track active and completed parking sessions.
- [ ] Release a spot only after validating its corresponding ticket.
- [ ] Prevent duplicate exits.
- [ ] Calculate fees using parking duration and vehicle category.
- [ ] Keep pricing policies replaceable.
- [ ] Handle expected errors without corrupting parking state.
- [ ] Test normal operations, invalid operations, and boundary cases.

## Testing Scenarios

At minimum, verify the following:

1. A vehicle can enter when a compatible spot is available.
2. Entry fails when no compatible spot is available.
3. A released spot can be allocated again.
4. A compact vehicle and a large vehicle receive the appropriate spot categories.
5. An invalid ticket cannot release an occupied spot.
6. A ticket cannot be used for a second exit.
7. Parking fees are calculated correctly for different durations.
8. Partial hours are rounded up.
9. An exit time earlier than the entry time is rejected.
10. Failed operations do not leave the system in an inconsistent state.

Use deterministic time values in tests rather than depending on the actual system clock.

## Hints and Further Reading

The following chapters contain concepts that may help with this project:

- **Chapter 12 — State Pattern:** Managing changes in the status of parking sessions.
- **Chapter 25 — Strategy Pattern:** Keeping pricing policies interchangeable.
- **Chapter 44 — Ownership-Driven Architecture:** Deciding which component owns parking state and when ownership should change.
- **Chapter 46 — Shared Ownership and Interior Mutability:** Understanding when shared mutable access is appropriate.
- **Chapter 50 — Newtypes and Domain-Specific Types:** Distinguishing identifiers such as `TicketId`, `SpotId`, and `VehicleId`.
- **Chapter 56 — Atomic Operations and Synchronization Trade-offs:** Relevant if multiple entrances or concurrent operations are introduced.
- **Chapter 57 — Async Traits and Component Architecture:** Relevant if the system later communicates with external services asynchronously.

These are references, not a required list of patterns. Choose the simplest design that satisfies the requirements.

## Possible Extensions

Once the initial system works, consider adding:

- multiple floors and parking zones;
- reservations;
- vehicle registration and lookup;
- different pricing periods;
- daily or subscription-based parking;
- payment processing and receipts;
- persistent storage;
- multiple entry and exit terminals;
- concurrent vehicle entry and exit operations.

## Project Review

Before considering the project complete, review your design:

- Are the domain rules enforced consistently?
- Can an invalid operation corrupt occupancy or session data?
- Can pricing change without rewriting parking management?
- Are identifiers and monetary values represented appropriately?
- Are errors distinguishable from infrastructure failures if persistence is introduced?
- Does the design remain understandable without unnecessary abstractions?

## Summary

This project focuses on modeling a small domain correctly and preserving its invariants as the system changes. Its central concerns are spot allocation, parking-session lifecycle, ticket validation, and pricing.

Prefer composition and clear domain boundaries over an inheritance hierarchy of vehicle and parking-spot classes. The implementation and architectural choices are yours to make.