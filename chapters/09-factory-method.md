# Chapter 9

# Factory Method: Naming the Creation Decision

## Learning objectives

- identify when creation is a behavior rather than a constructor detail;
- use constructors, traits, closures, and factories without mechanical translation;
- separate domain construction from I/O and configuration;
- support polymorphic values in Rust;
- recognize when Factory Method is already a normal function.

## The export system knows too many formats

A reporting application creates a destination from a configuration string:

```rust
fn exporter(format: &str) -> Option<Box<dyn Exporter>> {
    match format {
        "text" => Some(Box::new(TextExporter)),
        "json" => Some(Box::new(JsonExporter)),
        _ => None,
    }
}

trait Exporter {
    fn export(&self, rows: &[String]) -> String;
}

struct TextExporter;
impl Exporter for TextExporter {
    fn export(&self, rows: &[String]) -> String { rows.join("\n") }
}

struct JsonExporter;
impl Exporter for JsonExporter {
    fn export(&self, rows: &[String]) -> String {
        format!("[{}]", rows.iter().map(|row| format!("\"{row}\"")).collect::<Vec<_>>().join(","))
    }
}

fn main() {
    let exporter = exporter("json").unwrap();
    println!("{}", exporter.export(&["Ada".to_owned()]));
}
```

The match is the factory. It turns a runtime choice into a polymorphic exporter. Whether to name it a Factory Method depends on whether creation is an important responsibility and whether implementations have lifecycle or configuration requirements.

## Construction versus creation

A constructor creates a value in a known form. A factory can decide between forms, validate configuration, acquire resources, or choose a set of implementation objects.

```rust
#[derive(Debug, Clone, Copy)]
enum TransportKind {
    Http,
    Queue,
}

trait Transport {
    fn send(&self, payload: &[u8]) -> Result<(), &'static str>;
}

struct HttpTransport;
impl Transport for HttpTransport {
    fn send(&self, payload: &[u8]) -> Result<(), &'static str> {
        println!("http {} bytes", payload.len());
        Ok(())
    }
}

struct QueueTransport;
impl Transport for QueueTransport {
    fn send(&self, payload: &[u8]) -> Result<(), &'static str> {
        println!("queue {} bytes", payload.len());
        Ok(())
    }
}

fn create_transport(kind: TransportKind) -> Result<Box<dyn Transport>, &'static str> {
    match kind {
        TransportKind::Http => Ok(Box::new(HttpTransport)),
        TransportKind::Queue => Ok(Box::new(QueueTransport)),
    }
}
```

A `TransportKind` enum prevents unknown format strings. An enum of variants with embedded configuration can carry the factory decision all the way to construction:

```rust
#[derive(Debug, Clone)]
enum TransportConfig {
    Http { endpoint: String },
    Queue { topic: String },
}

impl TransportConfig {
    fn build(&self) -> Result<Box<dyn Transport>, &'static str> {
        match self {
            TransportConfig::Http { endpoint } => {
                if endpoint.is_empty() { Err("HTTP endpoint is empty") } else { Ok(Box::new(HttpTransport)) }
            }
            TransportConfig::Queue { topic } => {
                if topic.is_empty() { Err("queue topic is empty") } else { Ok(Box::new(QueueTransport)) }
            }
        }
    }
}
```

## Trait objects at the boundary

Trait objects are appropriate when the caller truly needs to hold heterogeneous implementations behind one interface:

```rust
fn dispatch(payload: &[u8], transport: &dyn Transport) -> Result<(), &'static str> {
    transport.send(payload)
}
```

A generic implementation can avoid allocation when the factory decision is resolved at compile time:

```rust
fn dispatch_generic<T: Transport>(payload: &[u8], transport: &T) -> Result<(), &'static str> {
    transport.send(payload)
}

fn main() {
    dispatch_generic(b"message", &HttpTransport).unwrap();
}
```

The factory result is trait-object based because runtime configuration determines the concrete value. This is not an argument to make every service dynamic.

## Closure factories

A single factory operation can be a closure rather than a service trait:

```rust
fn create_and_send<F>(payload: &[u8], factory: F) -> Result<(), &'static str>
where
    F: FnOnce() -> Box<dyn Transport>,
{
    factory().send(payload)
}

fn main() {
    create_and_send(b"hello", || Box::new(HttpTransport)).unwrap();
}
```

Closures are useful for dependency injection and local construction. They do not document a family of factory operations as clearly as a trait or enum.

## Factory methods on traits

Traditional Java classes often use virtual factory methods in subclasses. Rust can express a `create` operation through an associated function or trait:

```rust
trait TransportFactory {
    fn create(&self) -> Box<dyn Transport>;
}

struct HttpFactory;
impl TransportFactory for HttpFactory {
    fn create(&self) -> Box<dyn Transport> { Box::new(HttpTransport) }
}

struct QueueFactory;
impl TransportFactory for QueueFactory {
    fn create(&self) -> Box<dyn Transport> { Box::new(QueueTransport) }
}

fn send_with_factory<F: TransportFactory>(factory: &F) -> Result<(), &'static str> {
    factory.create().send(b"payload")
}
```

This can hide runtime implementation selection behind an object. It is useful if each factory owns lifecycle configuration and opens resources.

## Factory and resource lifecycle

A factory that creates a database connection should return a resource with a documented close or drop behavior:

```rust
struct Connection;

impl Connection {
    fn close(&mut self) { println!("connection closed"); }
}

trait ConnectionFactory {
    fn connect(&self, address: &str) -> Result<Connection, &'static str>;
}

struct DirectFactory;
impl ConnectionFactory for DirectFactory {
    fn connect(&self, address: &str) -> Result<Connection, &'static str> {
        if address.is_empty() { Err("missing address") } else { Ok(Connection) }
    }
}
```

A real connection should implement `Drop` or expose an async close method. Creation and destruction need one lifecycle owner.

## Java comparison

Java Factory Method often uses subclasses overriding `createProduct()`. Rust can use a trait factory object, but associated types or a plain function are often simpler. The underlying intent is to defer one creation decision while keeping the caller dependent only on a product interface.

## When Factory Method is unnecessary

- A constructor has no real decision and returns one concrete type.
- An enum and `match` are sufficient.
- The caller needs no polymorphic result.
- Separate `HttpTransport::new` and `QueueTransport::new` functions are clearer.
- The factory adds one forwarding method for every call.

## Worked refactoring

Initial code:

```rust
fn make_exporter(format: &str) -> Box<dyn Exporter> {
    match format {
        "text" => Box::new(TextExporter),
        "json" => Box::new(JsonExporter),
        other => panic!("unknown exporter: {other}"),
    }
}
```

Refactor unknown data into a result:

```rust
#[derive(Debug, PartialEq, Eq)]
enum ExportError {
    UnknownFormat(String),
}

fn make_exporter(format: &str) -> Result<Box<dyn Exporter>, ExportError> {
    match format {
        "text" => Ok(Box::new(TextExporter)),
        "json" => Ok(Box::new(JsonExporter)),
        other => Err(ExportError::UnknownFormat(other.to_owned())),
    }
}
```

The factory now handles external failure explicitly rather than panicking.

## Common mistakes

- Using panic for runtime configuration errors.
- Returning `Box<dyn Trait>` when the concrete type is known.
- Encoding the factory decision in a magic string instead of an enum.
- Making factory traits with a single implementation.
- Separating creation from lifecycle cleanup.

## Exercises

1. Add XML export and return a typed configuration error.
2. Replace a string factory with `TransportKind`.
3. Create generic and trait-object versions of an HTTP exporter.
4. Define a connection factory that makes resources and a `close` method.
5. Compare three constructors with one factory function in a small design review.

## Chapter summary

Factory Method is useful when code must select or construct a family of implementations from one creation boundary. Rust may express that boundary with an enum and `match`, a closure, an associated function, or a trait. Avoid trait objects and factory traits until configuration or heterogeneous return types require them.

## Further reading

- Gang of Four Factory Method pattern.
- Rust API Guidelines for constructors and fallible creation.
- Abstract Factory in Chapter 10.
