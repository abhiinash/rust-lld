# Chapter 63

# Case Study: Vending Machine

## Project Overview

Design a vending machine that accepts money, allows customers to select products, dispenses purchased items, and returns change.

The system must manage both the machine's runtime state and its physical resources: product inventory, inserted credit, and available change.

The central challenge is ensuring that a purchase either completes correctly or fails without silently losing the customer's money or corrupting inventory.

## Requirements

The machine must support the following operations:

1. **Accept money:** Allow a customer to insert an amount of money.
2. **Display products:** Show available products and their prices.
3. **Select a product:** Allow selection of an available product.
4. **Validate payment:** Reject a purchase when the inserted credit is insufficient.
5. **Dispense a product:** Dispense the selected product after successful payment.
6. **Return change:** Return any remaining credit after a successful purchase.
7. **Cancel a purchase:** Allow a customer to cancel and receive their inserted money back, subject to the machine's refund capability.

## Domain Rules and Constraints

The following rules must remain true:

- A product cannot be dispensed if it is out of stock.
- A product cannot be dispensed without sufficient credit.
- A product's inventory must never become negative.
- A purchase must not consume credit before its payment and dispensing outcome are handled correctly.
- Change returned must not exceed the customer's remaining credit.
- A cancellation must not result in the customer losing their inserted credit.
- The machine must not accept a new purchase while another purchase is still being processed.
- Failed operations must not silently consume inventory or money.
- All monetary values must use an exact representation rather than floating-point arithmetic.

Consider the relationship between payment, inventory deduction, and physical dispensing. A real machine may encounter a hardware failure after payment has been accepted, so the system needs a defined failure policy.

## Features

### 1. Product Inventory

Each product should have:

- a unique identifier;
- a name;
- a price;
- an available quantity.

The machine should support multiple products and prevent selection of unavailable items.

### 2. Payment and Credit

The machine should track the customer's inserted credit during a purchase.

The customer must have enough credit to purchase the selected product. If the inserted amount exceeds the price, the remaining amount should be returned as change.

### 3. Change Management

The machine should track its available change.

A purchase requiring change should only complete if the machine can provide the required amount. Consider whether the machine should reject a payment, request another payment amount, or use another defined policy when it cannot return change.

### 4. Purchase Cancellation

Customers should be able to cancel before the purchase is completed.

The machine should return the inserted credit and restore any resources reserved for the canceled purchase.

### 5. Dispensing Failure

The system should account for the possibility that dispensing hardware fails.

Define what happens to:
- the customer's payment;
- the product inventory;
- the machine's change;
- the purchase record.

The system should distinguish a successful purchase from a failed or incomplete dispensing operation.

## Suggested Completion Checklist

- [ ] Represent products and their prices.
- [ ] Track product inventory.
- [ ] Model the machine's purchase states.
- [ ] Accept and track inserted credit.
- [ ] Reject insufficient payments.
- [ ] Prevent purchases of unavailable products.
- [ ] Calculate and return change.
- [ ] Track available change.
- [ ] Support purchase cancellation and refunds.
- [ ] Define behaviour for dispensing failures.
- [ ] Prevent invalid state transitions.
- [ ] Ensure money and inventory remain consistent after failures.

## Testing Scenarios

At minimum, verify the following:

1. Money can be inserted while the machine is idle.
2. A product can be purchased with sufficient credit.
3. A purchase with insufficient credit is rejected.
4. An out-of-stock product cannot be purchased.
5. The correct change is returned after a successful purchase.
6. A purchase requiring unavailable change is handled according to the defined policy.
7. Canceling a purchase returns the inserted credit.
8. A failed dispensing operation follows the defined recovery policy.
9. Inventory is not reduced by a rejected purchase.
10. A completed or canceled purchase cannot be processed again.
11. Invalid operations do not leave the machine in an inconsistent state.

## Hints and Further Reading

The following chapters cover concepts relevant to this project:

- **Chapter 27 — State Pattern:** Useful for modeling the machine's runtime states and allowed transitions.
- **Chapter 41 — Error Handling as an Architectural Concern:** Relevant to distinguishing insufficient credit, unavailable inventory, and hardware failures.
- **Chapter 49 — Type-State:** Useful for exploring compile-time restrictions on operations that are only valid in certain states.
- **Chapter 50 — Newtypes and Domain-Specific Types:** Relevant to representing money, product identifiers, and purchase identifiers.
- **Chapter 51 — Phantom Types:** Useful for understanding how type-state markers can represent states without storing runtime data.
- **Chapter 56 — Atomic Operations and Synchronization Trade-offs:** Relevant if multiple operations can access inventory or payment state concurrently.

An enum-based state machine and a type-state design are both valid approaches to explore. The choice should depend on whether the machine's states are primarily runtime data or compile-time protocol constraints.

## Possible Extensions

Once the initial system works, consider adding:

- multiple payment methods;
- coin and note denomination tracking;
- product reservations during payment;
- inventory replenishment;
- maintenance mode;
- purchase receipts and transaction history;
- hardware interfaces for payment acceptance and dispensing;
- concurrent access to inventory;
- persistent transaction records and recovery after power failure.

## Project Review

Before considering the project complete, review the following:

- Are invalid state transitions prevented?
- Can inventory or credit become inconsistent after a failed operation?
- Is change availability considered before completing a purchase?
- Is cancellation handled independently from successful dispensing?
- Is hardware failure distinguishable from ordinary purchase rejection?
- Is the design flexible enough to support additional payment methods?

## Summary

This project explores state-driven behaviour and resource management in a system with physical constraints.

The machine must coordinate customer credit, product inventory, and change while handling cancellation and dispensing failures. The challenge is to preserve those invariants across every possible transition, not simply to make the successful purchase path work.