# Chapter 65

# Case Study: E-Commerce Order Processing

## Project Overview

Design an e-commerce order-processing system that coordinates inventory, payment, shipment, and customer notifications.

A customer should be able to place an order, have its payment processed, and eventually receive the purchased items. The system must track the order's progress and handle failures across the services involved.

Unlike a simple operation within one component, an order workflow may involve several independent systems. A successful database transaction in one component does not guarantee that every other component has completed its work.

## Requirements

The system must support the following operations:

1. **Order creation:** Accept an order containing one or more products and their quantities.
2. **Inventory reservation:** Check product availability and reserve the required stock.
3. **Payment processing:** Attempt to collect payment for the order.
4. **Order confirmation:** Confirm an order after the required inventory and payment operations succeed.
5. **Shipment creation:** Arrange shipment for a confirmed order.
6. **Order cancellation:** Cancel an order when an unrecoverable failure prevents completion.
7. **Customer notification:** Notify customers about relevant order events and status changes.
8. **Order tracking:** Allow customers or operators to inspect the current order status and its history.

## Domain Workflow

An order should support the following lifecycle:

- **Created:** The order has been submitted.
- **Payment Pending:** Inventory and payment processing are underway.
- **Confirmed:** The required payment and inventory operations have succeeded.
- **Shipped:** The shipment has been handed over for delivery.
- **Canceled:** The order has been canceled and applicable compensation actions have been handled.

The system should reject invalid transitions. For example, a canceled order must not become shipped through a delayed or duplicated event.

The exact internal workflow and intermediate states are design decisions.

## Domain Rules and Constraints

The following rules must be enforced:

- An order must contain at least one valid product and a positive quantity for each item.
- Inventory must not be oversold through competing reservations.
- Payment must correspond to the correct order and amount.
- An order must not be confirmed before its required payment and inventory operations succeed.
- A canceled order must not proceed through normal fulfillment.
- A shipment must correspond to a valid order.
- Repeated payment or shipment events must not cause duplicate operations.
- Inventory reservations must be released or otherwise reconciled when an order is canceled.
- Order history must accurately reflect significant state changes.
- Notification failure must not silently reverse an otherwise successful order operation.

## Features

### 1. Order Management

Each order should have:

- a unique order identifier;
- a customer identifier;
- one or more product entries;
- quantities and prices;
- a total amount;
- a current status;
- a record of relevant order events.

The system should retain enough information to explain how an order reached its current state.

### 2. Inventory Management

The inventory capability should:

- check product availability;
- reserve stock for an order;
- confirm or consume reserved stock when appropriate;
- release reservations when an order is canceled.

A reservation must not allow the same inventory units to be allocated to multiple orders.

### 3. Payment Processing

The payment capability should:

- initiate payment for an order;
- record payment outcomes;
- associate payment attempts with the correct order;
- handle failed and repeated requests;
- support refunds or payment reversals where applicable.

A payment request may time out even when the payment provider has successfully processed it. The system must account for uncertain outcomes rather than assuming every timeout means payment failure.

### 4. Shipment Management

The shipment capability should create a shipment for an eligible order and track its progress.

If shipment creation fails, the order should remain in an appropriate pending state rather than being incorrectly marked as shipped.

Define how shipment retries and duplicate requests are handled.

### 5. Notifications and Events

The system should emit relevant events for operations such as:

- order creation;
- payment success or failure;
- order confirmation;
- order cancellation;
- shipment creation;
- shipment status changes.

Notifications should communicate these events to customers without becoming a requirement for the underlying order operation to succeed.

### 6. Failure Handling and Compensation

The system must account for failures at different stages:

- **Inventory reservation failure:** Payment should not proceed as though stock were secured.
- **Payment failure:** The order should be canceled or returned to an appropriate state, and its inventory reservation should be released.
- **Shipment failure:** The order should remain pending shipment and support a defined retry or recovery process.
- **Notification failure:** The notification should be retried or recorded for later delivery without duplicating the order operation.
- **Duplicate event:** Processing the same event more than once must not repeat its financial or inventory effects.

Where an earlier operation has already succeeded, define the compensating action required when a later stage fails.

Do not assume that separate services can participate in one atomic transaction.

## Suggested Completion Checklist

- [ ] Model orders, order items, and order states.
- [ ] Implement inventory availability and reservation.
- [ ] Implement payment processing and outcome tracking.
- [ ] Confirm orders only after required operations succeed.
- [ ] Implement shipment creation and status tracking.
- [ ] Support cancellation and compensation.
- [ ] Emit and process order events.
- [ ] Prevent duplicate payment, inventory, and shipment operations.
- [ ] Handle uncertain external-service outcomes.
- [ ] Preserve order history.
- [ ] Handle notification retries independently.
- [ ] Test failures at every major workflow stage.

## Testing Scenarios

At minimum, verify the following:

1. An order with valid products can be created.
2. An order cannot reserve unavailable inventory.
3. Competing orders cannot reserve the same inventory units.
4. Successful payment and inventory reservation allow order confirmation.
5. Payment failure causes the appropriate cancellation or recovery behaviour.
6. Inventory reservations are released when an order is canceled.
7. Shipment creation failure does not incorrectly mark an order as shipped.
8. Duplicate payment events do not charge the customer twice.
9. Duplicate shipment requests do not create multiple shipments.
10. Notification failure does not undo a confirmed order.
11. Delayed events cannot move canceled orders into invalid states.
12. Retrying an operation after an uncertain outcome does not duplicate its effects.

## Hints and Further Reading

The following chapters cover concepts relevant to this project:

- **Chapter 27 — State Pattern:** Useful for modeling order lifecycle transitions.
- **Chapter 28 — Strategy:** Relevant to interchangeable payment, shipping, or pricing policies.
- **Chapter 32 — Event-Driven Architecture:** Useful for communicating order changes between independent components.
- **Chapter 35 — Middleware and Pipelines:** Relevant to validation and processing stages.
- **Chapter 36 — Repository and Unit-of-Work Patterns:** Useful for coordinating persistence within individual transactional boundaries.
- **Chapter 38 — Hexagonal Architecture and Ports/Adapters:** Relevant to isolating external payment, inventory, and shipping providers.
- **Chapter 41 — Error Handling as an Architectural Concern:** Useful for distinguishing business failures, infrastructure failures, and uncertain outcomes.
- **Chapter 57 — Async Traits and Component Architecture:** Relevant to asynchronous communication with external services.
- **Chapter 58 — Cancellation and Resource Lifecycle:** Useful for reasoning about interrupted asynchronous operations.
- **Chapter 59 — Backpressure and Bounded Communication:** Relevant if order events and notifications are processed through queues.

These chapters are references, not a required architecture or pattern checklist.

## Possible Extensions

Once the initial system works, consider adding:

- shopping carts and checkout sessions;
- discount codes and promotional pricing;
- multiple payment providers;
- partial refunds;
- partial shipments;
- product returns and exchanges;
- multiple warehouses;
- order cancellation after payment;
- durable event delivery;
- distributed order processing;
- customer-facing order tracking.

## Project Review

Before considering the project complete, review the following:

- Can an order reach an invalid state through delayed or duplicated events?
- Can inventory be reserved more than once?
- Can a payment be captured twice?
- Are compensation actions defined for operations that have already succeeded?
- Can the system recover from uncertain external-service outcomes?
- Are notification failures isolated from order fulfillment?
- Are local database transactions clearly distinguished from distributed workflow coordination?
- Can an operator determine why an order is pending, canceled, or delayed?

## Summary

This project focuses on coordinating a multi-stage business workflow across independent capabilities.

Inventory, payment, shipment, and notifications have different responsibilities and failure modes. The challenge is to keep the overall order lifecycle consistent without assuming that all participating components share one transaction.

The design should make workflow progress, failure handling, retries, and compensation explicit.