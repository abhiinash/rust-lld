# Chapter 66

# Case Study: Notification Service

## Project Overview

Design a notification service capable of delivering messages through different providers and transport channels.

The service should accept notification requests, validate them, select an appropriate template and provider, attempt delivery, and preserve the outcome.

It should support multiple delivery strategies while remaining resilient to provider failures and periods of high request volume.

## Requirements

The service must support the following operations:

1. **Submit notifications:** Accept notification requests containing a recipient and message-related information.
2. **Validate requests:** Reject invalid recipients or incomplete notification data.
3. **Select templates:** Generate message content using the appropriate notification template.
4. **Select providers:** Choose a suitable delivery provider based on notification type or configured policy.
5. **Deliver messages:** Send notifications through the selected provider.
6. **Retry failures:** Retry eligible failed deliveries according to a configurable policy.
7. **Track delivery status:** Preserve the current status and outcome of each notification.
8. **Collect metrics:** Record delivery attempts, successes, failures, and retry information.

## Domain Rules and Constraints

The following rules must be enforced:

- Invalid notifications must not reach delivery providers.
- Each notification must have a unique delivery identifier.
- A delivery attempt must be associated with its notification.
- A notification must not be retried indefinitely.
- Retry delays and attempt limits must be configurable.
- Duplicate requests must not unintentionally produce duplicate deliveries.
- Provider failures must be distinguishable from validation failures.
- Queue capacity must be bounded.
- Queue saturation must follow a defined policy rather than silently consuming unlimited memory.
- Delivery status must accurately represent the known outcome of a notification.

A provider timeout may leave the delivery outcome uncertain: the provider might have accepted the message even though the service did not receive a response. Consider how retries and duplicate prevention should account for this possibility.

## Features

### 1. Notification Types and Templates

Support multiple notification categories, such as:

- account notifications;
- order updates;
- security alerts;
- promotional messages.

Each category may have its own message template and required information.

Template selection and message generation should remain independent of the transport provider.

### 2. Delivery Providers

Support multiple delivery providers, initially using simple adapters such as:

- email;
- SMS;
- push notifications.

The service should be able to change providers without requiring changes to the notification's domain representation.

Provider-specific configuration and errors should remain isolated from the rest of the service.

### 3. Delivery Pipeline

A notification should pass through the following responsibilities:

- validation;
- template selection;
- provider selection;
- delivery attempt;
- retry handling;
- delivery-status persistence;
- metrics collection.

The implementation may compose these responsibilities differently, provided their boundaries remain clear.

### 4. Retry Policy

Failed deliveries should be retried according to a configurable policy.

The policy should support:

- maximum attempt count;
- delay between attempts;
- exponential backoff;
- classification of retryable and non-retryable failures;
- a final failed state after retry exhaustion.

Retries should not create an uncontrolled increase in traffic when a provider is unavailable.

### 5. Bounded Concurrency and Backpressure

The service should process notifications concurrently while limiting the number of queued and actively processed requests.

When the queue reaches capacity, define whether the service should:

- block producers;
- reject new requests;
- apply another explicit overload policy.

The choice should reflect the service's delivery guarantees and operational requirements.

### 6. Delivery Status and Persistence

Each notification should retain enough information to identify its delivery progress, including:

- delivery identifier;
- recipient;
- notification category;
- selected provider;
- current delivery status;
- attempt count;
- timestamps;
- final failure information, when applicable.

Distinguish a notification being accepted by the service from a notification being successfully delivered by a provider. The service should not claim more certainty than the provider's response supports.

## Suggested Completion Checklist

- [ ] Model notification requests and delivery identifiers.
- [ ] Support multiple notification categories.
- [ ] Validate recipients and notification data.
- [ ] Support configurable templates.
- [ ] Support interchangeable delivery providers.
- [ ] Implement the notification delivery pipeline.
- [ ] Track delivery status and attempt history.
- [ ] Implement bounded retries and exponential backoff.
- [ ] Distinguish retryable and non-retryable failures.
- [ ] Prevent unintended duplicate deliveries.
- [ ] Use bounded queues and define saturation behaviour.
- [ ] Collect delivery metrics.
- [ ] Preserve delivery outcomes across failures.

## Testing Scenarios

At minimum, verify the following:

1. A valid notification reaches the selected provider.
2. An invalid recipient is rejected before delivery.
3. The correct template is selected for each notification category.
4. Provider failure triggers the configured retry policy.
5. Retry exhaustion produces a final failure state.
6. Non-retryable failures are not repeatedly attempted.
7. Duplicate delivery identifiers do not create unintended duplicate notifications.
8. Queue saturation follows the defined overload policy.
9. Delivery status accurately reflects provider outcomes.
10. Concurrent processing respects configured capacity limits.
11. Provider failure does not prevent unrelated notifications from being processed.

## Hints and Further Reading

The following chapters cover concepts relevant to this project:

- **Chapter 25 — Strategy Pattern:** Useful for interchangeable delivery and retry policies.
- **Chapter 32 — Event-Driven Architecture:** Relevant to accepting notification requests from other application components.
- **Chapter 35 — Middleware and Pipelines:** Useful for composing validation, transformation, and delivery stages.
- **Chapter 36 — Repository and Unit-of-Work Patterns:** Relevant to preserving delivery status and attempt history.
- **Chapter 41 — Error Handling as an Architectural Concern:** Useful for distinguishing provider failures, validation errors, and infrastructure failures.
- **Chapter 57 — Async Traits and Component Architecture:** Relevant to asynchronous provider interfaces.
- **Chapter 58 — Cancellation and Resource Lifecycle:** Useful for reasoning about interrupted delivery attempts and worker shutdown.
- **Chapter 59 — Backpressure and Bounded Communication:** Directly relevant to queue capacity, worker concurrency, and overload handling.

These references are intended to help with design decisions, not prescribe a particular implementation.

## Possible Extensions

Once the initial service works, consider adding:

- notification scheduling;
- user notification preferences;
- delivery priorities;
- provider health monitoring and fallback;
- delivery receipts;
- dead-letter queues;
- rate limits per recipient or provider;
- notification batching;
- persistent queues;
- distributed workers;
- provider-specific delivery guarantees.

## Project Review

Before considering the project complete, review the following:

- Can a provider be replaced without changing notification-domain logic?
- Are validation and delivery responsibilities separated?
- Can retries cause duplicate notifications?
- Does the service distinguish accepted, attempted, and delivered notifications?
- Is queue capacity bounded under sustained load?
- Can one failing provider affect unrelated delivery channels?
- Can delivery workers shut down without losing track of in-progress work?
- Are metrics sufficient to identify provider failures and queue saturation?

## Summary

This project focuses on building a reliable notification pipeline with interchangeable providers, controlled retries, and bounded concurrency.

The central challenge is balancing delivery reliability with resource limits. A robust service must handle provider failures, duplicate requests, and overload without losing track of notification outcomes.