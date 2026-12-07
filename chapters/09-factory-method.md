# Factory Method: Naming the Creation Decision

## Learning objectives

By the end of this chapter, you should be able to:

- Identify when object creation is a meaningful design responsibility rather than a constructor detail.
- Distinguish constructors, factory functions, and the classic Factory Method pattern.
- Use enums, traits, closures, and trait objects to express creation decisions in Rust.
- Separate domain construction from configuration, I/O, and resource acquisition.
- Understand ownership and lifecycle responsibilities when factories create resources.
- Recognize when a simple constructor or `match` expression is better than introducing a factory abstraction.

## The problem: creation decisions spread throughout an application

Imagine a reporting application that can export reports in multiple formats. Initially, it supports plain text and JSON.

A straightforward implementation might look like this:

```rust
struct TextExporter;

impl TextExporter {
    fn export(&self, rows: &[String]) -> String {
        rows.join("\n")
    }
}

struct JsonExporter;

impl JsonExporter {
    fn export(&self, rows: &[String]) -> String {
        // Simplified illustrative implementation.
        format!("[{}]", rows.join(","))
    }
}
```

The application can construct either exporter directly:

```rust
let exporter = TextExporter;
let output = exporter.export(&rows);
```

This is perfectly reasonable when the application knows which concrete type it needs.

The situation changes when the format comes from runtime configuration:

```rust
let format = configuration.export_format();

if format == "text" {
    let exporter = TextExporter;
    // Export the report.
} else if format == "json" {
    let exporter = JsonExporter;
    // Export the report.
}
```

Now imagine that this decision appears in several places:

- The command-line interface selects an exporter.
- The background worker selects an exporter.
- The scheduled reporting service selects an exporter.
- The API endpoint selects an exporter.

Each component must know about the concrete exporter types and understand how to select between them.

The problem is no longer simply constructing an object. It is deciding **which implementation should be created**, and ensuring that the decision is made consistently.

This is where a factory becomes useful.

## 1. Construction versus creation

Construction and creation are closely related, but they describe different responsibilities.

A constructor normally creates a particular concrete type:

```rust
struct DatabaseConfig {
    address: String,
    port: u16,
}

impl DatabaseConfig {
    fn new(address: String, port: u16) -> Self {
        Self { address, port }
    }
}
```

The caller already knows that it wants a `DatabaseConfig`. The constructor's responsibility is to create that value.

A factory has a broader responsibility. It can:

- Select between multiple concrete implementations.
- Validate external configuration.
- Decide which construction process to use.
- Acquire or initialize resources.
- Return an implementation through a shared interface.

A factory does not necessarily need to be a separate struct or trait. It can simply be a function.

Consider the exporter example again.

First, define a common interface:

```rust
trait Exporter {
    fn export(&self, rows: &[String]) -> String;
}

struct TextExporter;

impl Exporter for TextExporter {
    fn export(&self, rows: &[String]) -> String {
        rows.join("\n")
    }
}

struct JsonExporter;

impl Exporter for JsonExporter {
    fn export(&self, rows: &[String]) -> String {
        // Simplified illustrative implementation.
        format!("[{}]", rows.join(","))
    }
}
```

Now define a factory function:

```rust
fn create_exporter(format: &str) -> Option<Box<dyn Exporter>> {
    match format {
        "text" => Some(Box::new(TextExporter)),
        "json" => Some(Box::new(JsonExporter)),
        _ => None,
    }
}
```

The function accepts a runtime decision and returns an exporter without requiring its caller to know the concrete implementation.

Usage:

```rust
fn generate_report(rows: &[String], format: &str) {
    let Some(exporter) = create_exporter(format) else {
        println!("Unsupported export format");
        return;
    };

    let output = exporter.export(rows);
    println!("{output}");
}
```

The creation decision now lives in one place.

Notice what has changed:

1. The reporting code depends on the `Exporter` interface.
2. The factory knows about the concrete exporter types.
3. The caller requests an exporter without constructing one directly.
4. Adding another implementation does not require duplicating the selection logic throughout the application.

The factory has become a boundary between the decision to create something and the code that uses the resulting object.

## 2. A factory does not always need a trait

It is easy to assume that every factory must return a trait object. That is not true.

Rust provides several ways to express creation decisions, and the appropriate choice depends on what the caller needs.

Consider a transport system:

```rust
struct HttpTransport;

struct QueueTransport;

enum TransportKind {
    Http,
    Queue,
}
```

If the application only needs to select between these two known variants, an enum and a `match` expression may be sufficient.

```rust
fn create_transport(kind: TransportKind) {
    match kind {
        TransportKind::Http => {
            println!("Creating HTTP transport");
        }
        TransportKind::Queue => {
            println!("Creating queue transport");
        }
    }
}
```

There is no reason to introduce a factory trait just to move this `match` expression into another method.

However, suppose the application must return a transport that can be used through a common interface.

```rust
trait Transport {
    fn send(&self, payload: &[u8]) -> Result<(), String>;
}

impl Transport for HttpTransport {
    fn send(&self, payload: &[u8]) -> Result<(), String> {
        println!("HTTP transport sending {} bytes", payload.len());
        Ok(())
    }
}

impl Transport for QueueTransport {
    fn send(&self, payload: &[u8]) -> Result<(), String> {
        println!("Queue transport sending {} bytes", payload.len());
        Ok(())
    }
}
```

Now the factory can return a common interface:

```rust
fn create_transport(kind: TransportKind) -> Box<dyn Transport> {
    match kind {
        TransportKind::Http => Box::new(HttpTransport),
        TransportKind::Queue => Box::new(QueueTransport),
    }
}
```

The distinction is important.

The enum represents a finite set of choices. The trait describes the behaviour that the resulting implementations share.

The `Box<dyn Transport>` allows the function to return different concrete types through one common interface.

This is dynamic dispatch: the concrete implementation is determined at runtime.

### Why `Box<dyn Transport>`?

A trait does not have a known concrete size by itself. Rust therefore cannot store an arbitrary implementation directly in a variable of type `dyn Transport`.

`Box` provides an owning pointer to a heap-allocated value. The pointer has a known size, while the actual value can be one of several concrete types.

The caller owns the returned box, and dropping it normally drops the contained transport as well.

This is useful when the concrete type is not known until runtime.

However, dynamic dispatch and heap allocation are not free. If the concrete type is already known, a generic function may be simpler and more efficient.

## 3. Static dispatch versus dynamic dispatch

Consider a function that sends a message using a transport.

One approach uses generics:

```rust
fn dispatch<T: Transport>(
    transport: &T,
    payload: &[u8],
) -> Result<(), String> {
    transport.send(payload)
}
```

The compiler generates code for the concrete types used with this function. This is called static dispatch.

For example:

```rust
let http = HttpTransport;
dispatch(&http, b"Hello");
```

The compiler knows that the implementation is `HttpTransport` when compiling this call.

Alternatively, the function can accept a trait object:

```rust
fn dispatch_dynamic(
    transport: &dyn Transport,
    payload: &[u8],
) -> Result<(), String> {
    transport.send(payload)
}
```

Now the concrete implementation can be selected at runtime.

```rust
let transport = create_transport(TransportKind::Http);
dispatch_dynamic(&*transport, b"Hello");
```

The difference is not simply performance. It is also about when the implementation choice must be made.

| Generic function | Trait-object function |
|---|---|
| Concrete type known at compile time | Concrete type can be selected at runtime |
| Static dispatch | Dynamic dispatch |
| Usually no trait-object allocation | May involve allocation when using `Box` |
| Each concrete type gets a compiled version | Multiple implementations share one interface boundary |

A factory returning a trait object is useful when runtime configuration genuinely determines which implementation the application needs.

It is not a reason to make every dependency dynamic.

## 4. Configuration should be validated before construction

The previous examples used enums to represent known choices. Real applications often receive configuration from external sources:

- Environment variables.
- Configuration files.
- Command-line arguments.
- API requests.
- Database records.

External input should not be trusted to contain valid configuration.

A common mistake is to pass arbitrary strings directly into the factory and panic when an unsupported value appears.

```rust
fn create_transport(format: &str) -> Box<dyn Transport> {
    match format {
        "http" => Box::new(HttpTransport),
        "queue" => Box::new(QueueTransport),
        _ => panic!("Unknown transport"),
    }
}
```

This turns an ordinary configuration error into a program crash.

Instead, represent invalid input explicitly.

```rust
#[derive(Debug, Clone, Copy)]
enum TransportKind {
    Http,
    Queue,
}

#[derive(Debug, PartialEq, Eq)]
enum TransportConfigError {
    UnknownTransport(String),
}

impl TryFrom<&str> for TransportKind {
    type Error = TransportConfigError;

    fn try_from(value: &str) -> Result<Self, Self::Error> {
        match value {
            "http" => Ok(Self::Http),
            "queue" => Ok(Self::Queue),
            other => Err(TransportConfigError::UnknownTransport(
                other.to_owned(),
            )),
        }
    }
}
```

The factory can now operate on a validated enum:

```rust
fn create_transport(kind: TransportKind) -> Box<dyn Transport> {
    match kind {
        TransportKind::Http => Box::new(HttpTransport),
        TransportKind::Queue => Box::new(QueueTransport),
    }
}
```

The application performs the two steps separately:

```rust
fn configure_transport(
    input: &str,
) -> Result<Box<dyn Transport>, TransportConfigError> {
    let kind = TransportKind::try_from(input)?;
    Ok(create_transport(kind))
}
```

This creates a clear boundary:

1. External input is parsed and validated.
2. A valid domain choice is represented using a type.
3. The factory constructs the corresponding implementation.

The factory no longer needs to understand every possible invalid string. It receives a valid choice.

This separation is useful because parsing external input and constructing domain objects are different responsibilities.

It also makes invalid states harder to represent after validation.

## 5. Closures as factories

A factory does not always need a dedicated trait.

Sometimes a caller only needs to supply a function that creates a value.

Rust closures can express this directly.

```rust
fn create_and_send<F>(
    factory: F,
    payload: &[u8],
) -> Result<(), String>
where
    F: FnOnce() -> Box<dyn Transport>,
{
    let transport = factory();
    transport.send(payload)
}
```

Usage:

```rust
create_and_send(
    || Box::new(HttpTransport),
    b"Hello",
)?;
```

The closure is the factory.

This can be useful when:

- A dependency needs to be created lazily.
- A function should control when construction happens.
- Tests need to provide alternative implementations.
- A full factory trait would introduce unnecessary structure.

The `FnOnce` bound means the closure is allowed to be called once. It can consume captured values, which makes it useful when construction requires ownership of some configuration or resource.

Other closure traits express different requirements:

| Trait | Behaviour |
|---|---|
| `Fn` | Can be called repeatedly without mutating its captured environment |
| `FnMut` | Can be called repeatedly and may mutate its captured environment |
| `FnOnce` | Can be called at least once, potentially consuming captured values |

Choose the weakest requirement that accurately describes how the factory will be used.

A closure is especially convenient for local construction logic. If the application needs a named abstraction with several operations or a clearly documented contract, a trait may be more appropriate.

## 6. Factory Method through traits

The classic GoF Factory Method pattern is commonly described using two roles:

- A **Creator** declares a method for creating a product.
- A **Concrete Creator** overrides that method to decide which product to create.

The client depends on the product abstraction rather than directly constructing concrete products.

In an object-oriented language, this is often implemented through inheritance and virtual methods.

Rust does not require class inheritance to express the same general design intention.

A trait can represent the creator contract:

```rust
trait TransportFactory {
    fn create(&self) -> Box<dyn Transport>;
}
```

Concrete factories implement that contract:

```rust
struct HttpFactory;

impl TransportFactory for HttpFactory {
    fn create(&self) -> Box<dyn Transport> {
        Box::new(HttpTransport)
    }
}

struct QueueFactory;

impl TransportFactory for QueueFactory {
    fn create(&self) -> Box<dyn Transport> {
        Box::new(QueueTransport)
    }
}
```

A consumer can work with any implementation:

```rust
fn send_with_factory(
    factory: &dyn TransportFactory,
    payload: &[u8],
) -> Result<(), String> {
    let transport = factory.create();
    transport.send(payload)
}
```

The caller does not need to know which concrete factory it received.

```rust
let factory: Box<dyn TransportFactory> = Box::new(HttpFactory);

send_with_factory(&*factory, b"Hello")?;
```

This design separates two decisions:

1. Which factory implementation should be used?
2. Which product does that factory create?

That extra separation can be useful, but it also introduces another abstraction.

If the only requirement is choosing between two transport implementations, an enum and a factory function may be clearer.

A factory trait becomes more valuable when different factory implementations carry their own configuration, policies, or resource-management responsibilities.

### Associated functions and object safety

Rust traits can also declare associated functions:

```rust
trait Product {
    fn create() -> Self;
}
```

This is useful when a concrete type knows how to construct itself.

However, this function does not take `self`. It cannot be called through an ordinary trait object such as `&dyn Product`, because the concrete implementing type is not known at runtime.

If the creation operation must be dispatched through a trait object, it needs an object-safe method, such as the earlier `create(&self) -> Box<dyn Transport>`.

This illustrates an important distinction: Rust traits are not simply replacements for Java interfaces. Their associated types, generic methods, receivers, and object-safety rules influence how an abstraction can be used.

## 7. Factories and resource lifecycles

Factories become particularly important when creating an object involves more than allocating memory.

Consider a database connection.

A connection may require:

- Network communication.
- Authentication.
- Resource allocation.
- Configuration validation.
- Timeout handling.
- Cleanup when the connection is no longer needed.

A factory can centralize the connection-creation process.

```rust
struct Connection {
    address: String,
}

impl Connection {
    fn send_query(&self, query: &str) {
        println!("Executing {query} on {}", self.address);
    }
}

trait ConnectionFactory {
    fn connect(&self, address: &str) -> Result<Connection, String>;
}

struct DirectConnectionFactory;

impl ConnectionFactory for DirectConnectionFactory {
    fn connect(&self, address: &str) -> Result<Connection, String> {
        if address.is_empty() {
            return Err("Database address is empty".to_owned());
        }

        Ok(Connection {
            address: address.to_owned(),
        })
    }
}
```

This is an illustrative connection, not a real database implementation. A production connection would need to handle network failures, authentication, and other operational concerns.

The important design question is: **who owns the resource after the factory creates it?**

In Rust, the returned value normally transfers ownership to the caller.

```rust
let factory = DirectConnectionFactory;

let connection = factory.connect("localhost:5432")?;

connection.send_query("SELECT 1");
```

When `connection` goes out of scope, its destructor runs.

For resources that need explicit cleanup, the implementation may use `Drop` or provide an explicit shutdown operation. Some asynchronous resources require an asynchronous close operation, which cannot simply be performed inside `Drop`.

The factory should not silently create a resource whose cleanup responsibility is unclear.

A good design makes the lifecycle understandable:

- The factory is responsible for successful construction.
- The returned value represents ownership of the resource.
- The owner controls how long the resource remains alive.
- Cleanup follows the resource's documented lifecycle contract.

This connects factory design directly to Rust's ownership model.

## 8. Separating domain construction from I/O

A factory can also become a convenient place to accidentally mix unrelated responsibilities.

Consider a function that:

1. Reads environment variables.
2. Parses configuration.
3. Opens a network connection.
4. Selects an implementation.
5. Constructs an object.

This may work initially, but it makes testing and reuse harder.

A better approach is to distinguish the stages.

**Configuration loading**

Responsible for reading external settings.

**Configuration validation**

Responsible for converting external data into valid domain types.

**Construction**

Responsible for creating the requested object.

**Resource acquisition**

Responsible for opening connections or acquiring other external resources.

These responsibilities do not always need separate modules or structs. The important thing is that their boundaries remain understandable.

For example:

```rust
#[derive(Debug)]
enum StorageKind {
    Local,
    Remote,
}

struct StorageConfig {
    kind: StorageKind,
    location: String,
}

trait Storage {
    fn save(&self, data: &[u8]) -> Result<(), String>;
}

struct LocalStorage {
    location: String,
}

impl Storage for LocalStorage {
    fn save(&self, data: &[u8]) -> Result<(), String> {
        println!("Saving {} bytes to {}", data.len(), self.location);
        Ok(())
    }
}
```

A factory can construct the local implementation:

```rust
fn create_storage(
    config: &StorageConfig,
) -> Result<Box<dyn Storage>, String> {
    match config.kind {
        StorageKind::Local => {
            if config.location.is_empty() {
                return Err("Storage location is empty".to_owned());
            }

            Ok(Box::new(LocalStorage {
                location: config.location.clone(),
            }))
        }
        StorageKind::Remote => {
            Err("Remote storage is not implemented".to_owned())
        }
    }
}
```

The example keeps external configuration loading outside the factory. The factory receives an already-created configuration value.

This makes the factory easier to test because tests can construct `StorageConfig` directly without depending on environment variables or configuration files.

It also prevents the factory from becoming an application-wide initialization function that knows too much about the outside world.

## 9. When Factory Method is unnecessary

A pattern should solve a real design problem. It should not be introduced simply because a design can be made to resemble a textbook diagram.

A factory is probably unnecessary when:

- A constructor creates one concrete type without making a meaningful decision.
- The caller already knows which implementation it needs.
- A small `match` expression is sufficient.
- No common interface is needed for the resulting objects.
- A factory trait would have only one implementation and no meaningful extension point.
- The factory simply forwards arguments to another constructor without adding responsibility.

For example:

```rust
struct User {
    name: String,
}

impl User {
    fn new(name: String) -> Self {
        Self { name }
    }
}
```

There is no need to create a `UserFactory` just to call `User::new`.

Similarly, if an application has only two simple implementations and the choice is local, a direct `match` can be the clearest solution.

The goal is not to hide every constructor. The goal is to put meaningful creation decisions in the right place.

## 10. Worked refactoring: replacing a panic with an explicit error

Consider this factory:

```rust
fn make_exporter(format: &str) -> Box<dyn Exporter> {
    match format {
        "text" => Box::new(TextExporter),
        "json" => Box::new(JsonExporter),
        other => panic!("Unknown exporter: {other}"),
    }
}
```

The problem is that an unsupported format is a runtime configuration error, not necessarily a programming bug.

Panicking prevents the caller from deciding how to handle that situation.

First, define an error type:

```rust
#[derive(Debug, PartialEq, Eq)]
enum ExportError {
    UnknownFormat(String),
}
```

Then change the return type:

```rust
fn make_exporter(
    format: &str,
) -> Result<Box<dyn Exporter>, ExportError> {
    match format {
        "text" => Ok(Box::new(TextExporter)),
        "json" => Ok(Box::new(JsonExporter)),
        other => Err(ExportError::UnknownFormat(other.to_owned())),
    }
}
```

Now the caller must handle the possibility of failure.

```rust
fn export_report(
    rows: &[String],
    format: &str,
) -> Result<String, ExportError> {
    let exporter = make_exporter(format)?;
    Ok(exporter.export(rows))
}
```

The `?` operator propagates the error to the caller rather than forcing the function to decide how the entire application should respond.

This is an important responsibility boundary.

The factory knows which formats it supports. The caller decides what to do if the requested format is unsupported.

For a command-line application, that might mean printing an error. For a web service, it might mean returning an appropriate HTTP response.

The factory does not need to know either application's presentation or protocol rules.

## 11. Common mistakes

### 1. Turning every constructor into a factory

A factory should exist because creation involves a meaningful decision or responsibility.

If a simple constructor is enough, use it.

### 2. Using strings for every creation decision

Magic strings are easy to mistype and difficult to validate.

When the available choices are known, an enum often represents them more clearly.

### 3. Returning trait objects unnecessarily

`Box<dyn Trait>` is useful when runtime polymorphism is required.

If the concrete type is known at compile time, generics or direct concrete values may be simpler.

### 4. Panicking on ordinary configuration errors

Unsupported formats, missing configuration, and invalid addresses should normally be represented using `Result`.

### 5. Introducing a factory trait too early

A trait with one implementation and no meaningful variation may add indirection without improving the design.

Start with a function. Introduce a trait when the creation contract genuinely needs to be shared or substituted.

### 6. Hiding resource ownership

A factory that opens connections or acquires resources must make ownership and cleanup responsibilities clear.

Creation is only one part of a resource's lifecycle.

### 7. Mixing configuration loading with construction

Reading environment variables, parsing external input, validating domain values, and constructing objects are different responsibilities.

Keep their boundaries understandable.

## Exercises

1. Extend the exporter example with a third format. Add a typed error for unsupported formats and write a test that verifies the error.

2. Replace the string-based transport selection with a `TransportKind` enum. Explain what errors this prevents.

3. Implement both a generic and a trait-object version of a function that sends data through a `Transport`. Explain when each version is useful.

4. Implement a `ConnectionFactory` that validates an address before creating a connection. Define who owns the returned connection and how its lifecycle should work.

5. Write a closure-based factory that creates a transport. Modify it so that construction can fail and return a `Result`.

6. Imagine a program with three concrete storage implementations. Compare these designs:
   - Separate constructors called directly by the caller.
   - An enum and a factory function.
   - A factory trait with multiple implementations.

   Explain which design you would choose and why.

7. Find a factory in an existing codebase or library. Identify what decision it centralizes, what it returns, and whether the abstraction is justified.

## Chapter summary

Factory Method addresses a creation problem: deciding which concrete implementation should be constructed while keeping the code that uses the result independent of that decision.

Rust offers several ways to express this idea:

- **Constructors** create a known concrete type.
- **Factory functions** centralize creation decisions.
- **Enums and `match`** represent and handle a finite set of alternatives.
- **Traits and trait objects** provide a shared interface for different implementations.
- **Closures** allow creation behaviour to be supplied as a dependency.
- **Factory traits** define a reusable contract for implementations that control creation.

The classic GoF pattern often uses inheritance and overridden methods. Rust can express its underlying intent through traits and composition, but a plain function is frequently the more idiomatic solution.

The central lesson is to separate a meaningful creation decision from the code that consumes the resulting object, without introducing more abstraction than the problem requires.

## Further reading

- *Design Patterns: Elements of Reusable Object-Oriented Software* — Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides (Factory Method).
- [The Rust Programming Language — Traits](https://doc.rust-lang.org/book/ch10-02-traits.html).
- [The Rust Programming Language — Trait Objects](https://doc.rust-lang.org/book/ch18-02-trait-objects.html).
- [The Rust Reference — Trait Objects](https://doc.rust-lang.org/reference/types/trait-object.html).
- [Rust API Guidelines — Constructors](https://rust-lang.github.io/api-guidelines/naming.html#c-conv-fn).