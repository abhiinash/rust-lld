# Chapter 43 

# Designing Stable Public Interfaces

## Learning objectives

By the end of this chapter, you should be able to:

- Separate the meaning of a public API from its internal implementation.
- Understand how public Rust types, fields, traits, and functions affect compatibility.
- Apply Semantic Versioning (SemVer) when evolving a library.
- Recognize changes that can break downstream users even when they appear additive.
- Hide unstable representations behind constructors and methods.
- Design focused traits that can evolve without unnecessarily breaking implementations.
- Use enums, generics, trait objects, and opaque return types deliberately in public interfaces.
- Document ownership, borrowing, lifetimes, dispatch, blocking, asynchronous behavior, and failure guarantees.
- Design migration paths when a breaking change is unavoidable.

## 1. The public struct that became too public

Imagine that you publish a Rust library for managing clients.

Initially, a client is represented by a public structure:

```rust
pub struct Client {
    pub id: u64,
    pub name: String,
}
```

A user of your library can construct and modify it directly:

```rust
let mut client = Client {
    id: 10,
    name: String::from("Alice"),
};

client.id = 20;
```

This seems convenient.

However, suppose you later decide that client identifiers should use a dedicated type, or that the name should be validated before construction.

You might want to change the structure:

```rust
pub struct Client {
    id: ClientId,
    name: ClientName,
}
```

You might also want to prevent callers from modifying the identifier after construction.

The problem is that downstream users have already been given access to the original representation.

They may depend on:

- Constructing the structure with a literal.
- Reading its fields directly.
- Mutating its fields.
- Comparing its fields with primitive values.
- Serializing its exact representation.

Changing the representation can break their code.

This is the cost of exposing implementation details as public contracts.

A public API is not simply a collection of functions and types. It is a set of promises that other programs may rely on.

Once published, those promises can be difficult to change.

## 2. Separate public meaning from internal representation

A better design exposes the operations that callers actually need while keeping the internal representation private.

The original chapter introduces a `ClientId` newtype:

```rust
mod public_api {
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct ClientId(u64);

    impl ClientId {
        pub fn new(value: u64) -> Result<Self, &'static str> {
            if value == 0 {
                Err("zero ID")
            } else {
                Ok(Self(value))
            }
        }
    }

    pub trait ClientLookup {
        fn name(&self, id: ClientId) -> Option<String>;
    }
}
```

Notice the tuple field:

```rust
pub struct ClientId(u64);
```

The type is public, but its field is private.

External callers cannot directly construct it using `ClientId(10)`.

Instead, they use the constructor:

```rust
let id = ClientId::new(10)?;
```

The constructor establishes the invariant that an identifier cannot be zero.

The library can later change the internal representation without requiring callers to know about it.

For example, the implementation might eventually use a different integer type or a more complex internal representation.

As long as the public behavior remains compatible, callers can continue using the same API.

### Information hiding

This is an example of information hiding.

The API exposes what callers need to know while concealing details that should remain under the library's control.

Consider the difference:

| Public representation | Encapsulated representation |
|---|---|
| Public fields | Private fields |
| Direct construction | Validating constructors |
| External mutation | Controlled methods |
| Representation-dependent callers | Behavior-dependent callers |
| Difficult internal changes | More freedom to evolve |

The objective is not to hide everything.

A library should expose useful capabilities. It should simply avoid exposing details that callers do not need to depend on.

### Public API as a contract

Suppose a library provides:

```rust
pub struct ClientId(u64);

impl ClientId {
    pub fn new(value: u64) -> Result<Self, IdError>;
}
```

This establishes several expectations:

- An identifier can be created through `new`.
- Invalid identifiers are rejected.
- Callers do not need to know how the identifier is represented.
- The library controls the construction invariant.

The implementation may change, but these expectations should remain true.

A useful design question is:

**If I replace the internal implementation tomorrow, which parts of this interface must remain unchanged for callers to continue working?**

Those parts form the public contract.

## 3. Semantic Versioning and API compatibility

Libraries evolve.

A library may add functionality, improve performance, fix bugs, or redesign internal components.

However, downstream applications need a way to understand whether an update is likely to break their code.

This is the purpose of Semantic Versioning, commonly abbreviated as SemVer.

A version has three components:

```text
MAJOR.MINOR.PATCH
```

For example:

```text
2.4.1
```

| Component | Meaning |
|---|---|
| MAJOR | Incompatible public API changes |
| MINOR | Backward-compatible functionality additions |
| PATCH | Backward-compatible fixes |

### Patch releases

A patch release should generally fix bugs without changing the public API in an incompatible way.

For example:

```text
2.4.1 -> 2.4.2
```

A library fixes an incorrect internal calculation while preserving its documented behavior and public interface.

### Minor releases

A minor release adds functionality while maintaining compatibility with existing callers.

For example:

```text
2.4.1 -> 2.5.0
```

A library adds a new function:

```rust
pub fn find_client_by_name(name: &str) -> Option<ClientId>;
```

Existing callers should continue working.

However, there is an important qualification: adding a public item is not guaranteed to be source-compatible in every possible situation. A new method can create name-resolution conflicts with downstream extension traits, and new enum variants or required trait methods can break callers.

Compatibility must be evaluated against the actual API and its usage patterns.

### Major releases

A major release allows incompatible public API changes.

For example:

```text
2.5.0 -> 3.0.0
```

The library might:

- Change a public function's signature.
- Remove a public type.
- Rename a public method.
- Change an ownership contract.
- Replace a public error representation.
- Require callers to use a different construction process.

These changes may be justified, but they should be deliberate and documented.

### SemVer is about the contract, not just compilation

A change can preserve compilation while breaking the documented behavior.

For example, suppose a function promises to return results in ascending order.

A new implementation returns the same type but changes the ordering.

Existing code may still compile, yet its behavior may be incorrect.

Similarly, changing whether a function blocks, whether it performs network access, or whether it can panic may violate expectations even when the function signature remains identical.

API compatibility includes behavioral guarantees, not merely type signatures.

## 4. Public structs and the cost of exposing fields

Public fields are one of the most important compatibility decisions in Rust library design.

Consider:

```rust
pub struct ServerConfig {
    pub port: u16,
    pub workers: usize,
}
```

External code can construct it directly:

```rust
let config = ServerConfig {
    port: 8080,
    workers: 4,
};
```

Now imagine the library needs to add a field:

```rust
pub struct ServerConfig {
    pub port: u16,
    pub workers: usize,
    pub timeout_ms: u64,
}
```

Existing struct literals no longer compile because callers must provide the new field.

Adding a field to a public struct is therefore often a breaking change.

### Private fields preserve control

A more flexible design is:

```rust
pub struct ServerConfig {
    port: u16,
    workers: usize,
}

impl ServerConfig {
    pub fn new(port: u16, workers: usize) -> Result<Self, &'static str> {
        if port == 0 || workers == 0 {
            return Err("invalid configuration");
        }

        Ok(Self { port, workers })
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn workers(&self) -> usize {
        self.workers
    }
}
```

Callers use the constructor and accessors rather than constructing the structure directly.

The library retains control over:

- Construction.
- Validation.
- Internal representation.
- Future fields.
- Mutation rules.

It can add an internal timeout field without requiring every caller to update a struct literal.

### What about public builder APIs?

A builder is another way to support extensible construction.

```rust
pub struct ServerConfigBuilder {
    port: u16,
    workers: usize,
    timeout_ms: u64,
}

impl ServerConfigBuilder {
    pub fn new() -> Self {
        Self {
            port: 8080,
            workers: 4,
            timeout_ms: 5_000,
        }
    }

    pub fn port(mut self, port: u16) -> Self {
        self.port = port;
        self
    }

    pub fn workers(mut self, workers: usize) -> Self {
        self.workers = workers;
        self
    }

    pub fn timeout_ms(mut self, timeout_ms: u64) -> Self {
        self.timeout_ms = timeout_ms;
        self
    }

    pub fn build(self) -> Result<ServerConfig, &'static str> {
        if self.port == 0 || self.workers == 0 {
            return Err("invalid configuration");
        }

        Ok(ServerConfig {
            port: self.port,
            workers: self.workers,
            timeout_ms: self.timeout_ms,
        })
    }
}
```

A builder gives the library room to introduce new optional settings without requiring callers to provide every field themselves.

This is particularly useful for configuration objects with many optional parameters.

Chapter 11 introduced the Builder pattern. Chapter 52 explores compile-time-validated builder APIs in greater depth.

### When are public fields reasonable?

Private fields are not mandatory for every public structure.

Public fields can be appropriate when:

- The type is intentionally a simple data-transfer structure.
- Its representation is part of the intended contract.
- It has no important construction invariants.
- The library is willing to accept the compatibility consequences.

The decision should be intentional.

Do not expose fields simply because doing so makes the first implementation shorter.

## 5. Enum evolution and exhaustive matching

Enums are useful because they represent a closed set of alternatives.

However, that same property creates a compatibility concern when an enum is public.

Consider:

```rust
pub enum ConnectionState {
    Connecting,
    Connected,
    Disconnected,
}
```

A downstream user might write:

```rust
match state {
    ConnectionState::Connecting => {
        println!("Connecting");
    }

    ConnectionState::Connected => {
        println!("Connected");
    }

    ConnectionState::Disconnected => {
        println!("Disconnected");
    }
}
```

The match is exhaustive.

Now imagine that the library adds:

```rust
pub enum ConnectionState {
    Connecting,
    Connected,
    Disconnected,
    Reconnecting,
}
```

The old match no longer handles every possible variant.

The downstream application fails to compile.

Adding an enum variant can therefore be a breaking change.

### The non_exhaustive attribute

Rust provides `#[non_exhaustive]` for types that a library expects may gain additional variants or fields.

For example:

```rust
#[non_exhaustive]
pub enum ConnectionState {
    Connecting,
    Connected,
    Disconnected,
}
```

External crates must account for the possibility of future variants:

```rust
match state {
    ConnectionState::Connecting => {
        println!("Connecting");
    }

    ConnectionState::Connected => {
        println!("Connected");
    }

    ConnectionState::Disconnected => {
        println!("Disconnected");
    }

    _ => {
        println!("Other state");
    }
}
```

The wildcard arm allows the library to introduce new variants without forcing every downstream caller to update its match.

There is a trade-off.

Callers can no longer rely on exhaustive knowledge of all variants.

### Non-exhaustive structs

The same attribute can also be applied to public structs:

```rust
#[non_exhaustive]
pub struct ClientInfo {
    pub name: String,
}
```

External crates cannot construct the structure using a complete struct literal, even if its fields are public.

They must use the library's provided construction mechanisms.

This gives the library room to add fields later.

### Choosing between exhaustive and non-exhaustive types

Use an exhaustive public enum when the set of variants is intentionally fixed and callers benefit from knowing all possibilities.

Use a non-exhaustive enum when future variants are expected and downstream callers should tolerate additions.

The decision communicates an important part of the API's evolution policy.

## 6. Trait evolution and compatibility

Traits define capabilities that other types can implement.

They are central to Rust's abstraction model.

However, public traits require particular care because downstream crates may implement them.

Consider:

```rust
pub trait ClientLookup {
    fn name(&self, id: ClientId) -> Option<String>;
}
```

A downstream application might implement this trait for its own type.

```rust
struct DatabaseClientLookup;

impl ClientLookup for DatabaseClientLookup {
    fn name(&self, id: ClientId) -> Option<String> {
        // Look up the client.
        None
    }
}
```

Now suppose the library adds another required method:

```rust
pub trait ClientLookup {
    fn name(&self, id: ClientId) -> Option<String>;

    fn email(&self, id: ClientId) -> Option<String>;
}
```

Every existing downstream implementation must now implement `email`.

The change breaks those implementations.

### Default trait methods

One possible evolution technique is to add a default implementation:

```rust
pub trait ClientLookup {
    fn name(&self, id: ClientId) -> Option<String>;

    fn email(&self, _id: ClientId) -> Option<String> {
        None
    }
}
```

Existing implementations do not need to provide the new method.

This can preserve compatibility when the default behavior is genuinely correct for all existing implementors.

However, default methods are not a universal solution.

A default that silently returns incorrect or misleading data can preserve compilation while violating the meaning of the capability.

Also, adding a default method can introduce method-name conflicts in downstream code.

Compatibility must consider both behavior and name resolution.

### Prefer focused capability traits

Another approach is to avoid making one large trait responsible for every possible operation.

Instead of continuously extending `ClientLookup`, introduce another trait:

```rust
pub trait ClientLookup {
    fn name(&self, id: ClientId) -> Option<String>;
}

pub trait ClientEmailLookup {
    fn email(&self, id: ClientId) -> Option<String>;
}
```

Now a type only needs to implement the capabilities it actually supports.

This is useful when capabilities are optional or independently meaningful.

It also aligns with the Interface Segregation Principle discussed in Part I.

### Required methods versus optional capabilities

Consider a logging library.

It might begin with:

```rust
pub trait Logger {
    fn log(&self, message: &str);
}
```

Later, the library wants to support structured logging.

Instead of adding multiple required methods to the original trait, it could define a separate capability:

```rust
pub trait StructuredLogger {
    fn log_event(&self, event: &LogEvent);
}
```

This allows the API to evolve without forcing every existing logger implementation to support a new capability.

### Sealed traits

Sometimes a library wants to expose a trait for generic use but prevent external crates from implementing it.

Rust libraries can use the sealed-trait pattern for this purpose.

A private or inaccessible sealing trait is used as a supertrait, preventing external implementations while allowing the library to control the set of implementors.

This can give the library more freedom to evolve the trait.

However, sealing reduces extensibility.

Use it when the library needs to control implementations for correctness or compatibility reasons, not merely to restrict users unnecessarily.

## 7. Return types and implementation flexibility

A public function's return type is part of its contract.

Consider:

```rust
pub fn clients() -> Vec<Client>
```

This promises callers a `Vec<Client>`.

That might be perfectly reasonable.

But it also commits the library to that concrete collection type.

If the library later wants to return a lazy iterator or a custom collection, changing the signature may break callers.

Sometimes an abstraction is more appropriate.

### Returning an iterator

A function might return:

```rust
pub fn client_names() -> impl Iterator<Item = String>
```

This exposes the iterator capability without exposing its concrete implementation type.

The caller can iterate over the values without depending on the underlying iterator structure.

This provides implementation flexibility, but it does not make the return type completely unconstrained.

The public contract still specifies:

- That the return value implements `Iterator`.
- That each item is a `String`.
- Any documented ordering or behavior.
- Any relevant ownership and lifetime guarantees.

Changing the hidden return type is only safe when the replacement continues satisfying the promised contract.

### The purpose of impl Trait

`impl Trait` is useful when the implementation type is not important to callers.

It allows the library to return a concrete type while exposing only the selected capability.

For example:

```rust
pub fn active_clients(
    clients: Vec<Client>,
) -> impl Iterator<Item = Client> {
    clients.into_iter().filter(|client| client.is_active())
}
```

The caller does not need to know that the implementation uses a filtered vector iterator.

However, the API still promises an iterator yielding owned `Client` values.

If callers need a particular collection interface, indexing, mutation, or a specific ownership model, returning an iterator may not be appropriate.

### Public opaque types are still public contracts

A hidden concrete type does not mean the library can change every aspect of its behavior.

For example, callers may depend on:

- The iterator item type.
- The lifetime of borrowed data.
- Whether iteration consumes the source.
- Whether the iterator is fused.
- Whether iteration performs expensive work.
- Whether the returned object is `Send` or `Sync`, if those bounds are promised.

Abstraction hides representation, not behavior.

### Avoid exposing types unnecessarily

A library should ask what callers actually need.

If they need iteration, expose an iterator.

If they need random access, expose an appropriate collection interface.

If they need a stable domain value, expose that value.

Do not expose a concrete internal collection simply because it happens to be used by the first implementation.

## 8. Ownership and borrowing are part of the public contract

Rust APIs communicate ownership through their signatures.

Consider three functions:

```rust
pub fn inspect(client: &Client);

pub fn consume(client: Client);

pub fn inspect_mut(client: &mut Client);
```

These signatures make different promises.

| Signature | Meaning |
|---|---|
| `&Client` | Caller retains ownership; function receives read-only access |
| `Client` | Function takes ownership of the value |
| `&mut Client` | Function receives exclusive mutable access |

These distinctions are not implementation details.

They determine how callers can use the API.

### Taking ownership

Suppose a function accepts:

```rust
pub fn submit(document: Document)
```

The caller transfers ownership of the document.

After the call, the caller cannot continue using the moved value unless it retained another valid copy or reference.

This can be an appropriate design when the function becomes responsible for processing or storing the document.

However, changing an existing public function from `&Document` to `Document` is a breaking change because callers must transfer ownership instead of borrowing.

### Borrowing

A function that only needs to inspect a value should often accept a reference:

```rust
pub fn validate(document: &Document) -> Result<(), ValidationError>
```

This communicates that the function does not need to own the document.

Borrowing also avoids unnecessary cloning.

### Mutable borrowing

A mutable reference grants exclusive access to modify a value.

```rust
pub fn normalize(document: &mut Document)
```

This can be appropriate when in-place modification is part of the intended API.

However, it also means the function can change the caller's value.

That behavior should be documented when it matters.

### Returning borrowed data

Consider:

```rust
pub fn name(&self) -> &str
```

This returns a reference tied to the lifetime of `self`.

The caller can inspect the name without taking ownership of a new `String`.

The lifetime relationship is important because the returned reference cannot outlive the object from which it was borrowed.

A public API should make these relationships understandable through its signatures and documentation.

### Ownership changes are compatibility changes

Changing a function from returning an owned `String` to returning `&str` might appear to reduce allocation.

But it changes the lifetime and ownership contract.

Callers may need to keep the original object alive.

Likewise, changing a borrowed argument to an owned argument can change how callers must manage their values.

Performance improvements should not be evaluated independently from API compatibility.

## 9. Document behavior that types alone cannot express

Rust's type system communicates many guarantees, but not everything.

A public API should document important behavioral properties.

The original chapter specifically identifies:

- Panic behavior.
- Blocking behavior.
- Asynchronous behavior.
- Lifetime behavior.

These are essential parts of a usable interface.

### Panic guarantees

Consider:

```rust
pub fn parse_config(input: &str) -> Config
```

The signature does not reveal whether malformed input causes a panic.

If invalid input is an expected possibility, a `Result` is usually a more appropriate API:

```rust
pub fn parse_config(
    input: &str,
) -> Result<Config, ConfigError>
```

If a function can panic under certain conditions, document those conditions.

Do not make callers discover them through production failures.

### Blocking behavior

A function may perform network access or wait for a long-running operation.

For example:

```rust
pub fn fetch_document(id: DocumentId) -> Result<Document, FetchError>
```

The signature does not reveal whether this operation blocks the current thread.

That matters greatly when the function is used inside a server or asynchronous runtime.

Document potentially blocking behavior explicitly.

### Asynchronous behavior

An asynchronous function has a different execution model:

```rust
pub async fn fetch_document(
    id: DocumentId,
) -> Result<Document, FetchError>
```

Callers need to know that it returns a future that must be awaited or otherwise executed.

They should also understand whether the implementation performs blocking operations internally.

An `async fn` is not automatically non-blocking.

If an asynchronous function calls blocking filesystem or network APIs directly, it may block the executor thread.

The API documentation should explain relevant execution constraints.

### Thread safety

If an API promises that a type implements `Send` or `Sync`, that promise affects where and how callers can use it.

These traits are important in concurrent and asynchronous Rust applications.

Do not treat thread-safety properties as incidental implementation details when they are part of the intended public capability.

### Error guarantees

Document:

- What errors may be returned.
- Which errors are recoverable.
- Whether retries may be appropriate.
- Whether an operation can partially complete.
- Whether a failure leaves the input unchanged.
- Whether an error contains diagnostic source information.

This is especially important for operations involving external systems.

A function that transfers money, writes data, or sends a network request may have failure semantics that cannot be understood from `Result<T, E>` alone.

## 10. Error types are part of API stability

Suppose a public library exposes:

```rust
pub fn connect() -> Result<Client, ConnectionError>
```

Callers may match on the variants of `ConnectionError`.

Changing or removing those variants can break downstream code.

Similarly, replacing a structured error enum with a generic string error may remove useful information.

Error types should therefore be designed with the same care as other public types.

### Exposing implementation errors

Suppose a library returns:

```rust
pub fn connect() -> Result<Client, SomeDatabaseDriverError>
```

Now callers depend on a specific database driver.

If the library changes its storage implementation, its public API may need to change.

A stable library can instead define its own error type:

```rust
#[derive(Debug)]
pub enum ConnectionError {
    InvalidConfiguration,
    AuthenticationFailed,
    Unavailable,
}
```

The internal implementation can translate driver errors into these stable categories.

It may also preserve the original error as a source for diagnostics.

This follows the same architectural principle discussed in Chapter 41.

### Non-exhaustive errors

If a library expects to introduce new error variants over time, it can consider:

```rust
#[non_exhaustive]
pub enum ConnectionError {
    InvalidConfiguration,
    AuthenticationFailed,
    Unavailable,
}
```

External callers must account for unknown future variants.

This provides flexibility but means callers cannot exhaustively enumerate every possible error.

The decision depends on the library's compatibility goals.

## 11. Documentation is part of the interface

An API can have a well-designed type signature and still be difficult to use if its behavior is undocumented.

Consider:

```rust
pub fn save(&mut self, document: Document) -> Result<(), SaveError>
```

The signature does not answer several important questions:

- Does the method overwrite an existing document?
- Does it guarantee durable persistence?
- Can the operation partially complete?
- Does it block?
- Does it consume the document even when saving fails?
- Can the caller retry safely?
- Does the operation preserve the document's identifier?

These questions can materially affect how callers use the API.

### Rust documentation comments

Rust supports documentation comments using `///`.

For example:

```rust
/// Saves a document to persistent storage.
///
/// Returns an error if the document cannot be stored.
///
/// The operation may block while communicating with the storage backend.
pub fn save(
    &mut self,
    document: Document,
) -> Result<(), SaveError> {
    todo!()
}
```

This documentation is compiled into the library's documentation and can be viewed through `cargo doc`.

### Examples are executable guidance

A good public API should include examples showing how callers are expected to use it.

For example:

```rust
let id = ClientId::new(10)?;

let client = lookup.name(id);

match client {
    Some(name) => println!("{name}"),
    None => println!("Client not found"),
}
```

Examples clarify:

- Construction.
- Ownership.
- Error handling.
- Expected call order.
- Intended usage patterns.

When practical, examples should be compiled and tested as documentation tests.

A code example that looks correct but does not compile can undermine trust in the API.

### Document the guarantees, not just the methods

A complete API contract should explain:

| Concern | What callers need to understand |
|---|---|
| Ownership | Is the value borrowed, consumed, or returned? |
| Mutation | Can the operation modify caller-owned state? |
| Lifetimes | How long are returned references valid? |
| Errors | What can fail and how is failure represented? |
| Panics | Under what conditions can the operation panic? |
| Blocking | Can it block the current thread? |
| Async | Does it return a future, and what execution constraints apply? |
| Thread safety | Can values be sent or shared across threads? |
| Side effects | Does it access files, networks, databases, or other external systems? |
| Consistency | Can an operation partially complete? |

Not every function needs a long explanation.

Document the properties that callers cannot safely infer from the signature alone.

## 12. Evolving an API without breaking callers

Stable APIs still need to evolve.

The objective is not to freeze a library forever.

It is to introduce changes in a way that gives users a reasonable migration path.

### Technique 1: Prefer additive capabilities

Instead of replacing an existing trait, introduce a new capability trait when the functionality is optional or independently meaningful.

This preserves existing implementations.

### Technique 2: Use constructors instead of public struct literals

Private fields allow the library to add internal representation details without requiring callers to construct every field themselves.

### Technique 3: Use non-exhaustive types when future extension is expected

This allows the library to add variants or fields without requiring every downstream user to handle them exhaustively.

### Technique 4: Provide conversion methods

When a representation must change, conversion methods can help callers migrate.

For example:

```rust
pub struct OldClientId(u64);

pub struct ClientId(u128);

impl From<OldClientId> for ClientId {
    fn from(old: OldClientId) -> Self {
        Self(old.0 as u128)
    }
}
```

This is illustrative. A real migration must consider the meaning and validity of the old values, not merely whether the numeric conversion is possible.

### Technique 5: Deprecate before removing

Rust supports deprecation attributes.

```rust
#[deprecated(
    since = "2.4.0",
    note = "Use ClientId::new instead."
)]
pub fn create_client_id(value: u64) -> ClientId {
    ClientId::new(value).expect("valid identifier")
}
```

This allows callers to receive compiler warnings while the old API remains available.

Deprecation gives users time to migrate before a future major release removes the old method.

A deprecated function should continue behaving according to its documented contract during the transition.

### Technique 6: Introduce compatibility adapters

Sometimes a new API has a different shape from the old one.

A compatibility adapter can allow existing callers to use the new implementation without immediately changing their code.

For example, an old interface may delegate internally to a newer service abstraction.

This is useful when the implementation needs a major internal redesign but downstream migration should happen gradually.

## 13. Public API design and the dependency graph

Public interfaces influence the dependency graph of an entire ecosystem.

Suppose a library exposes:

```rust
pub fn save(
    connection: &mut PostgresConnection,
    document: Document,
) -> Result<(), PostgresError>
```

Callers now depend on PostgreSQL-specific types.

The library has exposed its infrastructure choice.

A more abstract interface might be:

```rust
pub trait DocumentStore {
    fn save(
        &mut self,
        document: Document,
    ) -> Result<(), StoreError>;
}
```

Now the caller depends on the storage capability rather than one database implementation.

Different adapters can provide that capability.

```text
             APPLICATION
                  |
                  v
           DocumentStore
                  |
          +-------+-------+
          |       |       |
          v       v       v
       PostgreSQL File   Memory
        Adapter  Adapter Adapter
```

This is a direct connection to Chapter 38, Hexagonal Architecture and Ports/Adapters.

A stable interface helps isolate changes because the caller depends on the capability rather than the current implementation.

However, abstraction also has a cost.

If the library is explicitly a PostgreSQL driver, exposing PostgreSQL-specific types may be exactly what users expect.

The correct abstraction is the one that matches the library's purpose.

Do not hide useful functionality merely to avoid naming an implementation.

## 14. Versioning a Rust library in practice

A public library should have an explicit release policy.

A simplified workflow might look like this:

```text
             CURRENT API
                  |
            New requirement
                  |
                  v
          Evaluate compatibility
                  |
          +-------+-------+
          |               |
      Compatible      Incompatible
          |               |
          v               v
       MINOR             MAJOR
       RELEASE           RELEASE
          |               |
          v               v
       Add API        Migration guide
       Add tests      Deprecate old API
       Update docs    Update examples
          |               |
          +-------+-------+
                  |
                  v
             Publish release
```

Before publishing a change, consider:

1. Does existing downstream code still compile?
2. Does documented behavior remain the same?
3. Have ownership and lifetime requirements changed?
4. Have public error types changed?
5. Can downstream trait implementations still compile?
6. Can exhaustive enum matches still compile?
7. Have new blocking or asynchronous requirements been introduced?
8. Are migration instructions necessary?

Rust's ecosystem has tooling such as `cargo-semver-checks` that can help detect certain public API compatibility changes between releases.

Such tools are useful, but they cannot fully determine whether a behavioral guarantee has changed.

Automated API checks should complement deliberate review, documentation, and tests.

## 15. Common mistakes

### Mistake 1: Making every field public

This allows external callers to depend on the internal representation and makes future changes difficult.

Use private fields and controlled construction when invariants or future evolution matter.

### Mistake 2: Treating every addition as backward-compatible

Adding an enum variant or a required trait method can break downstream code.

Evaluate compatibility based on how callers actually use the API.

### Mistake 3: Exposing concrete infrastructure types unnecessarily

Returning a database driver's error type or requiring its connection object can make the library unnecessarily dependent on a particular implementation.

Expose the abstraction that matches the library's purpose.

### Mistake 4: Adding default trait methods without considering semantics

A default implementation preserves compilation only if its behavior is valid for existing implementors.

An incorrect default creates a behavioral compatibility problem.

### Mistake 5: Returning opaque types without documenting their guarantees

`impl Trait` hides the concrete type, but the promised trait bounds, item types, lifetimes, and behavior remain part of the public contract.

### Mistake 6: Changing ownership for performance without considering callers

Changing a borrowed parameter into an owned parameter can break callers and change resource responsibilities.

Performance improvements should preserve the intended API contract or be introduced through a deliberate migration.

### Mistake 7: Documenting only function arguments

Callers also need to understand blocking, panics, side effects, failure behavior, lifetime constraints, and thread-safety guarantees.

### Mistake 8: Freezing the API instead of planning its evolution

A stable API should still improve.

Private representation, focused capabilities, deprecation, conversion methods, and migration guides make evolution possible.

### Mistake 9: Depending on undocumented behavior

If callers depend on ordering, retry safety, mutation, or persistence guarantees, those expectations should be documented and tested.

Otherwise, internal changes can unexpectedly break downstream applications.

## 16. Exercises

1. **Add a field to a public struct without breaking construction:** Start with a public configuration structure. Redesign it using private fields and a constructor or builder so that an additional internal field can be introduced without requiring callers to provide it.

2. **Extend a trait compatibly:** Start with a public trait containing one required method. Add another capability without forcing existing downstream implementations to change. Compare a default method with a separate capability trait and explain the trade-offs.

3. **Hide a `HashMap` behind `get` and `insert`:** Design a public type that internally stores values in a `HashMap`. Expose controlled methods for insertion and lookup. Explain why callers should not need to depend on the internal collection representation.

4. **Define a SemVer policy for enum variants:** Design a public enum representing connection states. Decide whether it should be exhaustive or `#[non_exhaustive]`. Explain what happens to downstream matches when a new state is introduced.

5. **Write an API documentation example:** Design a small public Rust API with a constructor, a borrowed method, and an operation that returns `Result`. Write documentation that explains ownership, possible errors, and an example of correct usage.

6. **Evaluate an ownership change:** A library changes a function from accepting `&Document` to accepting `Document`. Explain why this can be a breaking change and identify a migration strategy.

7. **Design a stable storage abstraction:** A library currently exposes a PostgreSQL connection type in its public API. Redesign the interface so that callers depend on a storage capability while the library can change its internal adapter.

8. **Plan a major release:** A library needs to remove an outdated trait method and replace its error enum. Write a migration plan using deprecation, compatibility methods, documentation, and a major version release.

## Chapter summary

Stable public interfaces protect meaning and guarantees rather than implementation details.

A public API becomes a contract because other programs depend on its types, methods, ownership behavior, error categories, and documented guarantees.

Rust provides several tools for designing interfaces that can evolve:

- Private fields and constructors protect internal representation.
- Newtypes establish domain-specific invariants.
- Builders allow construction APIs to grow.
- `#[non_exhaustive]` allows public types to gain future variants or fields.
- Focused capability traits reduce unnecessary coupling.
- Default trait methods can support compatible extensions when their behavior is valid.
- `impl Trait` exposes capabilities without unnecessarily exposing concrete types.
- Deprecation and conversion methods provide migration paths.
- Documentation communicates behavioral guarantees that signatures alone cannot express.

Semantic Versioning provides a release framework, but compatibility must be evaluated in terms of both source code and documented behavior.

The central principle is:

**A stable API exposes what callers need to rely on while preserving the freedom to change everything they do not need to know.**

---

# Part V Complete

You have now completed the transition from individual design patterns to modern application architecture.

Part V examined how larger Rust applications organize responsibilities, dependencies, workflows, state, and infrastructure.

| Chapter | Subject | Architectural question |
|---|---|---|
| 31 | Dependency Injection in Rust | How do components receive their dependencies? |
| 32 | Event-Driven Architecture | How do components react to events without direct coordination? |
| 33 | Message Passing and Actor-Based Design | How can independent components communicate through messages? |
| 34 | Plugin Architectures and Capability Boundaries | How can an application support independent extensions? |
| 35 | Middleware and Pipelines | How can behavior be composed around a processing flow? |
| 36 | Repository and Unit-of-Work Patterns | How should persistence and transactional changes be organized? |
| 37 | Domain-Driven Design Fundamentals | How do we model domain concepts and protect their invariants? |
| 38 | Hexagonal Architecture and Ports/Adapters | How can the core remain independent of infrastructure? |
| 39 | Layered Architecture | How should responsibilities be separated into layers? |
| 40 | Functional Core, Imperative Shell | Which parts decide, and which parts perform effects? |
| 41 | Error Handling as an Architectural Concern | How should failures cross component boundaries? |
| 42 | Configuration and Extensible APIs | How should applications adapt to environments and new behaviors? |
| 43 | Designing Stable Public Interfaces | How can components evolve without unnecessarily breaking callers? |

The recurring lesson is that architecture is not primarily about choosing patterns or creating folders. It is about deciding where responsibilities belong, what components are allowed to depend on, how state and effects are controlled, and which guarantees must survive change.

## What comes next: Part VI — Advanced Rust Design

Part VI shifts the focus toward Rust's type system and memory model as architectural tools.

The next chapters examine how ownership, lifetimes, shared state, dispatch, type-level constraints, concurrency, and asynchronous resource management influence system design.

In particular, the next two chapters deserve a deeper theoretical treatment:

- **Chapter 44 — Ownership-Driven Architecture:** How ownership determines which component controls state, how resources move across boundaries, and how architecture can reduce synchronization.
- **Chapter 45 — Lifetimes and API Design:** How reference validity, borrowing relationships, and lifetime constraints influence the shape of public interfaces and component composition.

These chapters move from asking *where should this responsibility live?* to asking *who owns the data, how long does it remain valid, and what does that imply for the architecture?*