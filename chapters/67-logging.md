# Chapter 67

# Case Study: Logging Framework

## Learning objectives
- design a facade around handlers;
- compose filters and formatters;
- control shared ownership and writer locking;
- separate log policy from I/O;
- test formatter and handler behavior.

## Architecture

```rust
#[derive(Clone)]
struct LogRecord { level: &'static str, message: String }

trait Handler: Send + Sync { fn write(&self, record: &LogRecord) -> Result<(), &'static str>; }

trait Formatter { fn format(&self, record: &LogRecord) -> String; }

struct Logger<H, F> { handler: H, formatter: F }
impl<H: Handler, F: Formatter> Logger<H, F> { fn log(&self, record: LogRecord) -> Result<(), &'static str> { let text = self.formatter.format(&record); let _ = text; self.handler.write(&record) } }
```

## Ownership

A file writer is shared behind `Mutex` or is owned by one dedicated writer task. Async logging uses a bounded queue and a lifecycle-owned worker.

## Plugin handlers

Plugins implement Handler and are registered behind a capability boundary. Terminal and file adapters translate I/O errors to logging status.

## Tests

Test formatting, filtering, lock serialization, dropped queue, shutdown, and handler failure.

## Summary

The framework uses Facade, Decorator/Chain, strategy, and plugin patterns. It does not need a singleton merely to expose logging.
