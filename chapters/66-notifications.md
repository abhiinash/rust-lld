# Chapter 66

# Case Study: Notification Service

## Learning objectives
- separate notification policies and transport adapters;
- implement Strategy and pipeline behavior;
- apply bounded concurrency and retries;
- preserve delivery status;
- test provider failures.

## Domain

```rust
#[derive(Debug, Clone)]
struct Notification { recipient: String, body: String }

trait Sender: Send + Sync { fn send(&self, notification: &Notification) -> Result<(), &'static str>; }

struct EmailSender;
impl Sender for EmailSender { fn send(&self, _: &Notification) -> Result<(), &'static str> { Ok(()) } }

struct NotificationService<S> { sender: S }
impl<S: Sender> NotificationService<S> { fn notify(&self, notification: Notification) -> Result<(), &'static str> { self.sender.send(&notification) } }
```

## Delivery pipeline

Validation is first, then template selection, provider selection, retry policy, persistence, and metrics.

## Backpressure

A bounded channel owns queued notifications. If capacity fills, reject or block according to service semantics. Retries use attempt limits and exponential delay.

## Tests

Test invalid recipient, provider failure, retry exhaustion, duplicate delivery ID, and queue saturation.

## Summary

The service combines Strategy, middleware/pipeline, observer-like events, and bounded concurrency. Provider details stay behind adapters.
