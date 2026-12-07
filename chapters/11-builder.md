# Chapter 11

# Builder: Constructing Complex, Valid Objects

## Learning objectives

By the end of this chapter, you should be able to:

- Identify when constructors become ambiguous or difficult to use.
- Construct complex objects incrementally through an expressive API.
- Design ownership-safe builder methods in Rust.
- Distinguish required fields from optional configuration.
- Use runtime validation to reject invalid configurations.
- Use the type-state pattern to enforce construction requirements at compile time.
- Understand defaults as design decisions rather than arbitrary convenience values.
- Decide when a builder is justified and when a constructor or struct literal is simpler.

## The problem: a constructor with too many arguments

Imagine developing an HTTP client that needs to construct network requests.

A request might contain:

- A URL.
- An HTTP method.
- A timeout.
- A retry policy.
- Headers.
- An optional request body.
- Authentication information.

A straightforward constructor might look like this:

```rust
fn request(
    url: &str,
    method: &str,
    timeout_ms: u64,
    retries: u8,
    body: Option<&str>,
) {
    // Construct request.
}
```

A caller might use it like this:

```rust
fn main() {
    request(
        "https://example.com",
        "POST",
        30_000,
        3,
        None,
    );
}
```

This compiles as a function call, but the API is not particularly expressive.

What does `30_000` represent? Is `3` the retry count? Does the final `None` mean no body, or is there another optional field that was omitted?

The caller must remember the order and meaning of every argument.

The situation becomes more difficult as the object grows.

Suppose the request later gains a proxy, authentication settings, compression, and additional headers. The constructor becomes increasingly difficult to read and maintain.

There is also a deeper problem: not every combination of values is valid.

- A timeout should not be zero.
- A URL should be valid.
- Some HTTP methods should not be retried automatically.
- A body may be optional, but its representation must be valid.
- Some configuration values may be mutually exclusive.

A constructor can validate these conditions, but a long list of positional arguments makes the construction process difficult to understand.

The Builder pattern addresses this by allowing an object to be configured incrementally before it is created.

Instead of passing everything at once, the caller describes the desired configuration through named operations.

## 1. What is the Builder pattern?

Builder separates the construction of a complex object from the object itself.

The caller does not need to provide every configuration value in one constructor call. Instead, it uses a builder to specify the desired configuration and eventually asks the builder to produce the final object.

A typical builder has three responsibilities:

1. Store construction configuration.
2. Provide methods for modifying that configuration.
3. Validate the configuration and produce the final object.

The resulting object should have a clear validity contract.

A builder should not simply be a public collection of fields with a convenient method named `build()`.

Its purpose is to make construction understandable and to control which configurations are accepted.

### Construction versus configuration

Consider the distinction:

```rust
let request = Request::new(
    "https://example.com",
    Method::Get,
);
```

This is a direct constructor. It is appropriate when the required information is small and unambiguous.

A builder provides a different interface:

```rust
let request = RequestBuilder::new()
    .url("https://example.com")
    .method(Method::Get)
    .timeout_ms(5_000)
    .build();
```

The second form communicates each configuration decision through a named method.

This is particularly useful when an object has many optional settings or when construction requires validation.

## 2. A conventional Rust builder

Let's implement a request builder.

First, define the final request type:

```rust
use std::collections::HashMap;

#[derive(Debug, Clone, PartialEq, Eq)]
enum Method {
    Get,
    Post,
    Put,
    Delete,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Request {
    url: String,
    method: Method,
    timeout_ms: u64,
    retries: u8,
    headers: HashMap<String, String>,
    body: Option<String>,
}
```

The `Request` represents the completed object.

Its fields are private, so callers cannot directly create an invalid request by modifying them after construction.

Next, define an error type:

```rust
#[derive(Debug, PartialEq, Eq)]
enum BuildError {
    MissingUrl,
    InvalidUrl,
    InvalidTimeout,
}
```

Now define the builder:

```rust
struct RequestBuilder {
    url: Option<String>,
    method: Method,
    timeout_ms: u64,
    retries: u8,
    headers: HashMap<String, String>,
    body: Option<String>,
}
```

The builder stores the configuration before the final object exists.

The URL is represented by `Option<String>` because it is required but has not necessarily been supplied yet.

Other fields have initial values.

Implement the builder methods:

```rust
impl RequestBuilder {
    fn new() -> Self {
        Self {
            url: None,
            method: Method::Get,
            timeout_ms: 30_000,
            retries: 0,
            headers: HashMap::new(),
            body: None,
        }
    }

    fn url(mut self, url: impl Into<String>) -> Self {
        self.url = Some(url.into());
        self
    }

    fn method(mut self, method: Method) -> Self {
        self.method = method;
        self
    }

    fn timeout_ms(mut self, timeout_ms: u64) -> Self {
        self.timeout_ms = timeout_ms;
        self
    }

    fn retries(mut self, retries: u8) -> Self {
        self.retries = retries;
        self
    }

    fn header(
        mut self,
        name: impl Into<String>,
        value: impl Into<String>,
    ) -> Self {
        self.headers.insert(name.into(), value.into());
        self
    }

    fn body(mut self, body: impl Into<String>) -> Self {
        self.body = Some(body.into());
        self
    }
}
```

Each method consumes the builder, changes one part of its configuration, and returns the updated builder.

This allows method chaining.

The final step is `build()`:

```rust
impl RequestBuilder {
    fn build(self) -> Result<Request, BuildError> {
        if self.timeout_ms == 0 {
            return Err(BuildError::InvalidTimeout);
        }

        let url = self.url.ok_or(BuildError::MissingUrl)?;

        if !(url.starts_with("http://") || url.starts_with("https://")) {
            return Err(BuildError::InvalidUrl);
        }

        Ok(Request {
            url,
            method: self.method,
            timeout_ms: self.timeout_ms,
            retries: self.retries,
            headers: self.headers,
            body: self.body,
        })
    }
}
```

This example performs basic scheme validation, not complete URL validation. A production HTTP client should use a proper URL parser and validate according to its requirements.

The builder's `build()` method consumes the builder and returns either a valid `Request` or an error.

Usage:

```rust
fn main() {
    let request = RequestBuilder::new()
        .url("https://example.com/data")
        .method(Method::Get)
        .timeout_ms(5_000)
        .retries(2)
        .header("Accept", "application/json")
        .build()
        .unwrap();

    println!("{request:#?}");
}
```

The call site is easier to understand because each operation identifies the value being configured.

### Why does `build()` consume `self`?

Notice the method signature:

```rust
fn build(self) -> Result<Request, BuildError>
```

It takes ownership of the builder rather than borrowing it.

This is a deliberate API decision.

Once construction succeeds, the builder is no longer needed. Consuming it also prevents accidental reuse of the same builder after it has been converted into a final object.

The fields can be moved directly into the resulting request without cloning their contents.

This is particularly useful for owned values such as `String` and `HashMap`.

However, consuming `self` is not mandatory for every builder design. A builder that must produce several similar objects may instead use a borrowed `build(&self)` method, potentially cloning or otherwise sharing its configuration.

The choice depends on the intended ownership and reuse semantics.

## 3. Fluent APIs and ownership

Builder methods often form what is called a fluent interface.

A fluent interface allows operations to be chained so that the configuration reads like a sequence of decisions.

For example:

```rust
let request = RequestBuilder::new()
    .url("https://example.com")
    .method(Method::Post)
    .timeout_ms(10_000)
    .header("Content-Type", "application/json")
    .body("{\"message\":\"hello\"}")
    .build();
```

The methods return `Self`, allowing the next operation to continue with the updated builder.

In Rust, a common implementation uses:

```rust
fn setting(mut self, value: Value) -> Self {
    self.value = value;
    self
}
```

The method:

1. Takes ownership of the builder.
2. Mutates its local value.
3. Returns ownership to the caller.

Because Rust moves values rather than implicitly copying them, the previous builder value cannot normally be reused after the method consumes it.

This provides a convenient API without requiring interior mutability.

### Consuming methods versus mutable-reference methods

Another valid approach uses `&mut self`:

```rust
impl RequestBuilder {
    fn timeout_ms(&mut self, timeout_ms: u64) -> &mut Self {
        self.timeout_ms = timeout_ms;
        self
    }
}
```

Usage:

```rust
let mut builder = RequestBuilder::new();

builder
    .url("https://example.com")
    .timeout_ms(5_000)
    .retries(2);

let request = builder.build();
```

The builder remains available after each configuration method.

The two approaches have different ergonomics:

| Consuming builder | Mutable-reference builder |
|---|---|
| Methods take `self` | Methods take `&mut self` |
| Return updated ownership | Return a mutable reference |
| Natural ownership transfer | Natural repeated mutation |
| Convenient for chained construction | Convenient when configuration is performed across multiple statements |
| Usually prevents accidental reuse of the previous state | Builder can be modified repeatedly before construction |

Neither approach is inherently incorrect.

Consuming builders are common in Rust APIs because they work naturally with ownership and chaining. Mutable-reference builders are useful when the caller needs to retain and reuse the builder.

## 4. Required fields and optional configuration

Not every field should have a default.

Some values are optional by design, while others are essential to the existence of a valid object.

Consider the request:

| Field | Requirement | Possible treatment |
|---|---|---|
| URL | Required | Must be provided |
| HTTP method | Has a sensible default | Default to GET, if appropriate |
| Timeout | Required by the implementation, but can have a policy default | Positive default |
| Retry count | Optional configuration | Default to zero |
| Headers | Optional | Empty collection |
| Body | Optional | `None` |

The builder must distinguish between two different situations:

**A field is optional because the domain permits its absence.**

For example, an HTTP GET request may not need a body.

**A field is optional because the builder has not received it yet.**

For example, the URL is required by the final request, but the builder may not have received it.

These are not the same thing.

The final `Request` should not necessarily store its URL as `Option<String>` merely because the builder does.

The builder's temporary state and the final object's domain representation should be designed independently.

This distinction is fundamental to building valid objects.

## 5. Defaults are design policy

A builder often provides default values to reduce the amount of configuration required from callers.

For example:

```rust
impl Default for RequestBuilder {
    fn default() -> Self {
        Self {
            url: None,
            method: Method::Get,
            timeout_ms: 30_000,
            retries: 0,
            headers: HashMap::new(),
            body: None,
        }
    }
}
```

The builder can now be created with:

```rust
let request = RequestBuilder::default()
    .url("https://example.com")
    .build();
```

But defaults are not automatically safe.

Consider a retry count.

A retry may be harmless for an idempotent operation, but it can create duplicate effects for a non-idempotent operation.

For example, automatically retrying a payment operation could charge a customer more than once if the first attempt succeeded but the response was lost.

The builder should not silently assume that every operation can be retried.

One approach is to default retries to zero.

Another is to make retry configuration depend on an explicit policy.

The important lesson is:

**A default is a design decision about the behaviour of the resulting object.**

It should represent a safe and documented policy, not simply a convenient value.

Defaults should also be consistent with the object's invariants. A default timeout of zero would be invalid under the rules of the earlier example.

## 6. Runtime validation

The conventional builder validates its configuration when `build()` is called.

This is runtime validation.

It is useful when values originate from sources that cannot be fully checked during compilation:

- User input.
- Configuration files.
- Environment variables.
- Network requests.
- Database records.
- External APIs.

Consider an application that receives a timeout from a configuration file.

The compiler cannot know whether the file will contain a valid value when the program runs.

The builder must validate it.

```rust
fn validate_timeout(timeout_ms: u64) -> Result<(), BuildError> {
    if timeout_ms == 0 {
        return Err(BuildError::InvalidTimeout);
    }

    Ok(())
}
```

The builder can call this validation function during construction.

This approach has an important advantage: the final object is only created after the configuration passes its validation rules.

However, runtime validation has a limitation.

The compiler cannot prevent a caller from writing:

```rust
let result = RequestBuilder::new()
    .timeout_ms(0)
    .build();
```

The program compiles. The error appears only when `build()` executes.

That is appropriate for many real-world configurations, but some construction requirements can be represented directly in the type system.

## 7. Type-state: required fields at compile time

The type-state pattern represents the state of an object through its type.

Instead of storing every construction state as a runtime value, the builder's type changes as required operations are performed.

Consider the required URL.

A request cannot exist without one.

A conventional builder stores:

```rust
url: Option<String>
```

This means the URL may be missing until runtime validation.

A type-state builder can make the missing and present states different types.

First, define two state types:

```rust
struct Missing;
struct Present(String);
```

`Missing` represents the absence of a URL.

`Present(String)` represents a supplied URL.

Now define a generic builder:

```rust
use std::marker::PhantomData;

struct TypedRequestBuilder<U = Missing> {
    url: U,
    timeout_ms: u64,
    _state: PhantomData<U>,
}
```

Here, `U` represents the URL state.

The builder begins in the `Missing` state.

```rust
impl TypedRequestBuilder<Missing> {
    fn new() -> Self {
        Self {
            url: Missing,
            timeout_ms: 30_000,
            _state: PhantomData,
        }
    }

    fn url(self, url: impl Into<String>) -> TypedRequestBuilder<Present> {
        TypedRequestBuilder {
            url: Present(url.into()),
            timeout_ms: self.timeout_ms,
            _state: PhantomData,
        }
    }
}
```

Calling `.url()` consumes the original builder and returns a builder with a different type.

The transition is:

```text
TypedRequestBuilder<Missing>
            |
            | url(...)
            v
TypedRequestBuilder<Present>
```

Now define the remaining configuration method:

```rust
impl TypedRequestBuilder<Present> {
    fn timeout_ms(mut self, timeout_ms: u64) -> Self {
        self.timeout_ms = timeout_ms;
        self
    }
}
```

Finally, implement `build()` only for the state in which the URL exists:

```rust
impl TypedRequestBuilder<Present> {
    fn build(self) -> Request {
        Request {
            url: self.url.0,
            method: Method::Get,
            timeout_ms: self.timeout_ms,
            retries: 0,
            headers: HashMap::new(),
            body: None,
        }
    }
}
```

The caller can now write:

```rust
let request = TypedRequestBuilder::new()
    .url("https://example.com")
    .timeout_ms(5_000)
    .build();
```

But this cannot be used:

```rust
let request = TypedRequestBuilder::new().build();
```

There is no `build()` method implemented for `TypedRequestBuilder<Missing>`.

The compiler rejects the call.

The required URL is therefore enforced at compile time.

### What does `PhantomData` do?

`PhantomData` is a zero-sized marker used to tell the compiler about a type relationship that does not require an ordinary stored value.

In this example, the builder's generic parameter communicates its construction state.

The actual URL data is stored in `Missing` or `Present`, not in the marker itself.

`PhantomData` is useful in many type-level designs, including type-state APIs, ownership markers, and lifetime relationships.

It does not perform runtime validation or store hidden data.

We will explore phantom types and related compile-time techniques in the later advanced Rust chapters.

### Compile-time guarantees have limits

The type-state builder guarantees that a URL value was supplied before `build()` becomes available.

It does not guarantee that the URL is valid.

For example:

```rust
let request = TypedRequestBuilder::new()
    .url("not-a-valid-url")
    .build();
```

The type system sees a `String` stored inside `Present`. It does not automatically understand URL syntax.

The resulting object may still contain invalid external data.

A realistic builder can combine both techniques:

- Type-state ensures required construction steps have occurred.
- Runtime validation checks whether supplied values are semantically valid.

Compile-time guarantees and runtime validation solve different problems.

## 8. Type-state for multiple required fields

The previous example tracks one required field.

What happens when an object requires several fields?

Imagine a document that cannot exist without both a title and a body.

A type-state builder can represent both requirements.

```rust
struct Missing;
struct Present(String);

struct Document {
    title: String,
    body: String,
}
```

Define a builder with two independent state parameters:

```rust
struct DocumentBuilder<T = Missing, B = Missing> {
    title: T,
    body: B,
}
```

The initial state contains neither field:

```rust
impl DocumentBuilder<Missing, Missing> {
    fn new() -> Self {
        Self {
            title: Missing,
            body: Missing,
        }
    }
}
```

Now implement the title transition:

```rust
impl<B> DocumentBuilder<Missing, B> {
    fn title(
        self,
        title: impl Into<String>,
    ) -> DocumentBuilder<Present, B> {
        DocumentBuilder {
            title: Present(title.into()),
            body: self.body,
        }
    }
}
```

And the body transition:

```rust
impl<T> DocumentBuilder<T, Missing> {
    fn body(
        self,
        body: impl Into<String>,
    ) -> DocumentBuilder<T, Present> {
        DocumentBuilder {
            title: self.title,
            body: Present(body.into()),
        }
    }
}
```

The `build()` method exists only when both fields are present:

```rust
impl DocumentBuilder<Present, Present> {
    fn build(self) -> Document {
        Document {
            title: self.title.0,
            body: self.body.0,
        }
    }
}
```

Both configuration orders are valid:

```rust
let first = DocumentBuilder::new()
    .title("Design Notes")
    .body("A document about software design.")
    .build();

let second = DocumentBuilder::new()
    .body("A document about software design.")
    .title("Design Notes")
    .build();
```

The type system tracks both requirements independently.

The resulting state transition can be represented as:

```text
DocumentBuilder<Missing, Missing>
           |
       title(...)
           |
           v
DocumentBuilder<Present, Missing>
           |
        body(...)
           |
           v
DocumentBuilder<Present, Present>
           |
         build()
           |
           v
         Document
```

The body can also be supplied first.

### The cost of type-state

Type-state can be powerful, but it introduces additional types and implementations.

If an object has many independently required fields, the number of possible states can grow rapidly.

With two binary states, there are four possible combinations.

With five independent binary states, there are thirty-two possible combinations.

You do not necessarily need to implement every combination manually, but the API's type complexity still grows.

This can make type-state builders difficult to maintain and difficult for users to understand.

Use type-state when the construction requirements are important enough to justify the additional complexity.

For ordinary external configuration, a runtime-validated builder is often more practical.

## 9. Multi-phase builders

Some objects cannot be constructed in one simple sequence of independent field assignments.

Their construction follows a protocol.

Consider a connection that must receive an address before it can be authenticated and connected.

The required phases are:

1. Configure the address.
2. Provide authentication.
3. Establish the connection.

A conventional builder might allow these operations in any order, leaving the final validation to `build()`.

A type-state builder can make the sequence explicit.

First, define the states:

```rust
struct Unconfigured;
struct AddressSet;
struct Authenticated;
```

Then define the builder:

```rust
struct ConnectionBuilder<S> {
    address: String,
    credentials: Option<String>,
    state: std::marker::PhantomData<S>,
}
```

The initial builder has no address:

```rust
impl ConnectionBuilder<Unconfigured> {
    fn new() -> Self {
        Self {
            address: String::new(),
            credentials: None,
            state: std::marker::PhantomData,
        }
    }

    fn address(
        self,
        address: impl Into<String>,
    ) -> ConnectionBuilder<AddressSet> {
        ConnectionBuilder {
            address: address.into(),
            credentials: None,
            state: std::marker::PhantomData,
        }
    }
}
```

Authentication is only available after the address has been supplied:

```rust
impl ConnectionBuilder<AddressSet> {
    fn authenticate(
        self,
        credentials: impl Into<String>,
    ) -> ConnectionBuilder<Authenticated> {
        ConnectionBuilder {
            address: self.address,
            credentials: Some(credentials.into()),
            state: std::marker::PhantomData,
        }
    }
}
```

The final operation is only available after authentication:

```rust
impl ConnectionBuilder<Authenticated> {
    fn connect(self) -> Result<String, &'static str> {
        if self.address.is_empty() {
            return Err("Address cannot be empty");
        }

        let credentials = self.credentials.ok_or("Missing credentials")?;

        if credentials.is_empty() {
            return Err("Credentials cannot be empty");
        }

        Ok(format!("Connected to {}", self.address))
    }
}
```

Usage:

```rust
let connection = ConnectionBuilder::new()
    .address("localhost:5432")
    .authenticate("database-secret")
    .connect()?;
```

The builder represents a sequence of allowed operations.

This is no longer just a convenient way to configure fields. It is a protocol that guides the caller through a required lifecycle.

### A note about the example

The example uses a placeholder connection operation. A real implementation would need to handle authentication securely, perform network I/O, report connection failures, and define the lifetime of the resulting connection.

The example demonstrates the type-state structure, not a production connection implementation.

## 10. Builder and ownership of configuration

A builder often owns the values that will eventually become part of the final object.

Consider:

```rust
struct ApplicationConfig {
    name: String,
    description: String,
}
```

A builder might accept owned strings:

```rust
fn name(mut self, name: String) -> Self {
    self.name = Some(name);
    self
}
```

The caller transfers ownership:

```rust
let name = String::from("Worker");

let config = ConfigBuilder::new()
    .name(name);
```

After this call, the original `name` value has moved into the builder and cannot be used independently.

However, accepting `impl Into<String>` makes the API more flexible:

```rust
fn name(mut self, name: impl Into<String>) -> Self {
    self.name = Some(name.into());
    self
}
```

Now the caller can provide either a string literal or an owned `String`:

```rust
let builder = ConfigBuilder::new()
    .name("Worker");
```

The builder converts the input into the owned representation it needs.

### Borrowing versus owning

A builder does not always need to own every value immediately.

For example, a temporary builder could borrow data:

```rust
struct MessageBuilder<'a> {
    recipient: &'a str,
    subject: &'a str,
}
```

This can be useful when construction is short-lived and the resulting object does not need to outlive the borrowed data.

However, if the final object must own its data independently, the builder will eventually need to create owned values.

The decision should follow the intended lifetime of the resulting object.

### Avoid unnecessary cloning

A builder that consumes `self` can often move values into the final object.

For example:

```rust
Ok(Request {
    url,
    headers: self.headers,
    body: self.body,
    // ...
})
```

The values are transferred rather than cloned.

Cloning may be appropriate when the builder must remain reusable, but it should not be introduced without a reason.

## 11. Builder versus configuration objects

Not every object with many fields needs a builder.

Sometimes a configuration struct is sufficient.

Consider:

```rust
struct ServerConfig {
    host: String,
    port: u16,
    workers: usize,
    keep_alive: bool,
}
```

If callers should provide all these values directly, a struct literal is clear:

```rust
let config = ServerConfig {
    host: "127.0.0.1".to_owned(),
    port: 8080,
    workers: 4,
    keep_alive: true,
};
```

There is no need to introduce a separate builder merely because the struct has four fields.

A builder becomes more useful when:

- Several fields are optional.
- Defaults reduce repetitive configuration.
- Validation is nontrivial.
- Construction requires multiple steps.
- Some fields depend on other configuration values.
- The public API should hide internal representation.
- The final type should only be created after certain requirements are satisfied.

A configuration object represents the values.

A builder represents the process of assembling and validating those values.

These concepts can work together, but they are not interchangeable.

## 12. When a builder is the wrong solution

A builder is not automatically better than a constructor.

Consider a type with two required fields:

```rust
struct Point {
    x: f64,
    y: f64,
}
```

A direct constructor is sufficient:

```rust
impl Point {
    fn new(x: f64, y: f64) -> Self {
        Self { x, y }
    }
}
```

Introducing a builder would add another type and several methods without making construction meaningfully safer or clearer.

A builder is probably unnecessary when:

- The object has only a few required fields.
- Every field must be supplied every time.
- There are no meaningful defaults.
- Validation is simple and fits naturally inside a constructor.
- A struct literal is clearer.
- The builder merely renames positional arguments without adding useful behaviour.
- The construction process does not have meaningful stages.

There is also a common design mistake worth distinguishing.

If a function has too many arguments because it performs too many unrelated responsibilities, creating a builder may hide the problem rather than solve it.

For example, a function that simultaneously configures a database, initializes a logger, creates an HTTP client, and starts a server may need to be separated into smaller responsibilities.

A builder is a construction tool, not a substitute for good system decomposition.

## 13. Common mistakes

### 1. Making every field optional in the final object

A builder may temporarily store required values as `Option<T>`.

That does not mean the final object should also use `Option<T>`.

Once construction succeeds, required values should normally be represented directly.

### 2. Returning partially constructed objects

The final object should not escape before its invariants are satisfied.

Keep incomplete configuration inside the builder.

### 3. Providing unsafe defaults

A default retry count, timeout, or security setting can change application behaviour.

Defaults should represent deliberate, documented policies.

### 4. Using type-state for every field

Type-state is useful when construction requirements deserve compile-time enforcement.

Using it for every optional setting can create unnecessary generic complexity.

### 5. Confusing compile-time guarantees with semantic validation

A type-state builder can ensure that a value was supplied.

It cannot automatically guarantee that an arbitrary string is a valid URL, that a credential is accepted, or that a network connection succeeds.

Those conditions still require runtime validation.

### 6. Cloning everything during construction

When a consuming builder can transfer ownership, cloning every field may be unnecessary.

Understand the ownership relationship before choosing to clone.

### 7. Allowing silent overwrites without considering the API

A setter such as `.timeout_ms(5_000)` may overwrite a previous timeout.

That may be perfectly reasonable for a conventional builder.

However, when repeated configuration should be rejected, the API should represent that rule explicitly rather than silently replacing the previous value.

### 8. Building an abstraction around an already-simple constructor

A builder should reduce complexity, not merely add another layer between the caller and the object.

## Exercises

1. **Request builder:** Extend the request example with a required idempotency policy. Decide which HTTP methods can safely use automatic retries and represent the policy explicitly.

2. **Circle builder:** Implement a `CircleBuilder` that accepts a radius and rejects zero, negative, or non-finite values. Return a meaningful error.

3. **Document builder:** Implement a type-state builder for a document that requires both a title and a body. Allow either configuration order.

4. **Server configuration:** Create a server configuration with a host, port, worker count, and optional TLS settings. Decide which values should have defaults and which must be supplied.

5. **Ownership:** Create a builder that accepts an owned `String` and moves it into the final object. Compare it with a design that clones the string during `build()`.

6. **Runtime versus compile time:** Create two builders for the same object: one with runtime validation and another using type-state. Compare their APIs and explain which one you would choose.

7. **Multi-phase construction:** Design a connection builder that requires an address, authentication, and a connection operation in that order. Represent each phase with a distinct type.

8. **Design review:** Find a type in an existing Rust project that has a builder. Identify which construction problems it solves. Could a constructor or struct literal provide the same clarity?

## Chapter summary

Builder is useful when constructing an object involves multiple configuration decisions, optional settings, defaults, validation, or required stages.

Rust offers several ways to implement the pattern:

- **Conventional builders** store configuration and validate it when `build()` is called.
- **Consuming builders** use ownership to support fluent construction and move values into the final object.
- **Mutable-reference builders** allow repeated configuration through `&mut self`.
- **Type-state builders** represent construction states through generic types and restrict available operations at compile time.
- **Multi-phase builders** model a sequence of required construction operations.

The most important distinction is between compile-time and runtime requirements.

Type-state can ensure that required construction steps have occurred. Runtime validation determines whether the supplied values are actually valid.

Neither technique replaces the other.

A builder should make the construction process easier to understand and make invalid configurations harder to create. If a constructor or struct literal already expresses the requirements clearly, introducing a builder only adds unnecessary complexity.

## Further reading

- *Effective Java* — Joshua Bloch, Item 2: Consider a builder when faced with many constructor parameters.
- [The Rust Programming Language — Methods](https://doc.rust-lang.org/book/ch05-03-method-syntax.html).
- [The Rust Reference — Generic Parameters](https://doc.rust-lang.org/reference/items/generics.html).
- [The Rust Standard Library — `PhantomData`](https://doc.rust-lang.org/std/marker/struct.PhantomData.html).
- Type-state and phantom types in Chapters 51 and 52.
- Ownership and borrowing in the Rust Book.