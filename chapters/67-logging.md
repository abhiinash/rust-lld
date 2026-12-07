# Chapter 67

# Case Study: Logging Framework

## Project Overview

Design a reusable logging framework that allows applications to record events through configurable handlers and formatting policies.

The framework should provide a consistent logging interface while supporting different output destinations, such as the terminal and files. It should also support filtering, formatting, and controlled concurrent access to output resources.

The goal is to separate logging policy from the mechanics of writing log data.

## Requirements

The framework must support the following operations:

1. **Record log events:** Accept messages with an associated severity level.
2. **Filter records:** Decide which records should be processed based on configured logging rules.
3. **Format records:** Convert log records into a configurable textual representation.
4. **Handle output:** Send formatted records to one or more output handlers.
5. **Support multiple destinations:** Provide terminal and file handlers.
6. **Handle concurrent logging:** Ensure shared output resources are accessed safely.
7. **Report failures:** Handle formatting and output errors without silently discarding them.
8. **Support asynchronous logging:** Optionally process records through a bounded queue and a dedicated worker.

## Domain Rules and Constraints

The following requirements must be considered:

- A log record should contain at least a severity level and message.
- Filtering rules should be independent of output destinations.
- Formatting should be independent of the underlying I/O mechanism.
- A handler should have a clearly defined responsibility for writing records.
- Shared writers must not be accessed concurrently without appropriate synchronization.
- A failed handler must not silently appear to have successfully written a record.
- Asynchronous logging must use bounded buffering.
- Queue saturation must follow a defined policy.
- Worker shutdown must account for pending records and resource cleanup.
- Logging should not require a global singleton merely to expose a convenient interface.

## Features

### 1. Log Records and Severity Levels

Represent log records with relevant information, including:

- severity level;
- message;
- timestamp;
- optional target or module;
- optional structured fields.

Support common severity levels such as:

- Trace
- Debug
- Info
- Warn
- Error

The framework should allow filtering records according to configured severity thresholds.

### 2. Formatters

Provide configurable formatting for log records.

For example, a formatter may produce plain text containing a timestamp, severity, and message. Another may produce structured output such as JSON.

Formatting should not depend on whether the final destination is a terminal, file, or another handler.

### 3. Handlers

Support multiple output handlers, initially:

- terminal output;
- file output.

A handler should be responsible for writing records to its destination and reporting relevant failures.

The framework should allow additional handlers to be introduced without rewriting the logging interface.

### 4. Filtering and Composition

Support configurable filters and the composition of multiple handlers.

Consider how the framework should behave when:
- a record is rejected by a filter;
- multiple handlers receive the same record;
- one handler succeeds while another fails;
- a handler becomes unavailable.

Define whether handler failures should stop processing other handlers or be reported independently.

### 5. Ownership and Concurrent Output

The framework must account for shared output resources.

For example, a file writer may be shared behind synchronization, or it may be owned by a dedicated writer task.

Consider lock contention, serialization of writes, and the lifetime of shared resources.

### 6. Asynchronous Logging

As an optional feature, support asynchronous logging through a bounded queue and a dedicated worker.

Define:

- queue capacity;
- behaviour when the queue is full;
- how producers submit records;
- how worker failures are reported;
- how pending records are handled during shutdown.

The framework should distinguish between accepting a record into a queue and successfully writing it to the final destination.

### 7. Plugin Handlers

Allow additional handlers to be registered through a defined interface or capability boundary.

Potential handlers include remote logging services, custom file destinations, and application-specific output adapters.

Plugin handlers should not require direct access to unrelated internal logging state.

## Suggested Completion Checklist

- [ ] Define log records and severity levels.
- [ ] Implement configurable filtering.
- [ ] Support interchangeable formatters.
- [ ] Define a common handler interface.
- [ ] Implement terminal and file handlers.
- [ ] Provide a consistent logging interface.
- [ ] Separate formatting, filtering, and output responsibilities.
- [ ] Handle shared writer ownership and synchronization.
- [ ] Report handler failures.
- [ ] Support multiple handlers.
- [ ] Define asynchronous queue and shutdown behaviour if implemented.
- [ ] Support additional handlers through an extension boundary.

## Testing Scenarios

At minimum, verify the following:

1. A log record is formatted according to the selected formatter.
2. Records below the configured severity threshold are filtered.
3. Multiple handlers receive the records intended for them.
4. A file handler writes records correctly.
5. Concurrent writes do not corrupt shared output.
6. A handler failure is reported appropriately.
7. A failure in one handler follows the framework's defined behaviour for other handlers.
8. A full asynchronous queue follows the configured overload policy.
9. Worker shutdown handles pending records according to the defined policy.
10. Handler resources are released during shutdown.

## Hints and Further Reading

The following chapters cover concepts relevant to this project:

- **Chapter 17 — Facade:** Useful for exposing a simple logging interface over several internal components.
- **Chapter 25 — Strategy Pattern:** Relevant to interchangeable formatting and filtering policies.
- **Chapter 46 — Shared Ownership and Interior Mutability:** Useful for understanding shared writers, synchronization, and ownership.
- **Chapter 56 — Atomic Operations and Synchronization Trade-offs:** Relevant to concurrent logging and shared state.
- **Chapter 57 — Async Traits and Component Architecture:** Useful if handlers perform asynchronous I/O.
- **Chapter 58 — Cancellation and Resource Lifecycle:** Relevant to worker shutdown and resource cleanup.
- **Chapter 59 — Backpressure and Bounded Communication:** Directly relevant to asynchronous logging queues and overload behaviour.
- **Chapter 60 — Extensibility Under Rust's Constraints:** Useful for designing handler extension points and plugin boundaries.

These references are intended to guide design decisions, not prescribe a particular framework structure.

## Possible Extensions

Once the initial framework works, consider adding:

- structured JSON logging;
- log rotation;
- multiple file destinations;
- remote logging;
- buffered writes;
- configurable log levels per module;
- runtime configuration changes;
- timestamps and correlation identifiers;
- log sampling;
- asynchronous batching;
- plugin discovery and lifecycle management.

## Project Review

Before considering the project complete, review the following:

- Can formatting and filtering change independently of output destinations?
- Can new handlers be introduced without changing the logging interface?
- Is shared writer ownership clear?
- Can concurrent logging corrupt output?
- Are handler failures observable?
- Can asynchronous logging overload application resources?
- Is shutdown behaviour well-defined?
- Does the framework avoid unnecessary global state and singleton assumptions?

## Summary

This project focuses on building a reusable logging framework with composable handlers, configurable formatting, filtering, and controlled resource ownership.

The important design challenge is separating logging policy from I/O while keeping concurrent access, handler failures, and asynchronous resource lifecycles manageable.

A logging framework should provide a useful abstraction without hiding failures or introducing unnecessary global state.s