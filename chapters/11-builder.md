# Chapter 11

# Builder: Constructing Complex, Valid Objects

## Learning objectives

- identify when constructors become ambiguous or invalid;
- build objects incrementally with ownership-safe APIs;
- use the type-state pattern for compile-time validation;
- distinguish runtime validation from compile-time requirements;
- avoid builders that merely copy setters.

## The request with too many constructor arguments

A network request has an URL, timeout, retries, headers, and an optional body. The constructor takes so many strings and integers that its call sites become dangerous:

```rust
fn request(url: &str, timeout_ms: u64, retries: u8, body: Option<&str>) {}

fn main() {
    request("https://example.com", 30_000, 3, None);
}
```

The arguments are valid only in combinations. The timeout may be required to be positive, some retries require an idempotent method, and the URL must already include a scheme. A builder can make construction expressive, but a builder should enforce invariants rather than becoming a set of public fields.

## Basic builder

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Request {
    url: String,
    timeout_ms: u64,
    retries: u8,
    body: Option<String>,
}

#[derive(Debug, Default)]
struct RequestBuilder {
    url: Option<String>,
    timeout_ms: u64,
    retries: u8,
    body: Option<String>,
}

impl RequestBuilder {
    fn url(mut self, url: impl Into<String>) -> Self {
        self.url = Some(url.into());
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

    fn body(mut self, body: impl Into<String>) -> Self {
        self.body = Some(body.into());
        self
    }

    fn build(self) -> Result<Request, &'static str> {
        if self.timeout_ms == 0 { return Err("timeout must be positive"); }
        let url = self.url.ok_or("URL is required")?;
        if !url.starts_with("https://") { return Err("only HTTPS is accepted"); }
        Ok(Request { url, timeout_ms: self.timeout_ms, retries: self.retries, body: self.body })
    }
}

fn main() {
    let request = RequestBuilder::default()
        .url("https://example.com/data")
        .timeout_ms(5_000)
        .retries(2)
        .build()
        .unwrap();

    println!("{:?}", request);
}
```

Calling methods by consuming `self` makes chaining return ownership and prevents accidental reuse unless the type is cloned. Runtime validation is appropriate for external configuration or URL parsing.

## Compile-time-required fields

The missing URL should be caught before `build()` where possible:

```rust
struct Missing;
struct Present;

struct TypedRequestBuilder<U = Missing> {
    url: Option<String>,
    timeout_ms: u64,
    _url_state: std::marker::PhantomData<U>,
}

impl TypedRequestBuilder<Missing> {
    fn new() -> Self {
        Self { url: None, timeout_ms: 30_000, _url_state: std::marker::PhantomData }
    }

    fn url(self, url: impl Into<String>) -> TypedRequestBuilder<Present> {
        TypedRequestBuilder {
            url: Some(url.into()),
            timeout_ms: self.timeout_ms,
            _url_state: std::marker::PhantomData,
        }
    }
}

impl TypedRequestBuilder<Present> {
    fn timeout_ms(mut self, timeout_ms: u64) -> Self {
        self.timeout_ms = timeout_ms;
        self
    }

    fn build(self) -> Request {
        Request {
            url: self.url.unwrap(),
            timeout_ms: self.timeout_ms,
            retries: 0,
            body: None,
        }
    }
}

fn main() {
    let request = TypedRequestBuilder::new()
        .url("https://example.com")
        .timeout_ms(2_000)
        .build();
    println!("{:?}", request);
}
```

The `_url_state` marker is a PhantomData field. It gives the builder a state type without storing a value. Chapter 51 examines this in more detail.

## Default values as policy

A builder with defaults must state which values belong to the domain and which belong to infrastructure:

```rust
impl Default for RequestBuilder {
    fn default() -> Self {
        Self { url: None, timeout_ms: 30_000, retries: 3, body: None }
    }
}
```

A default retry count is dangerous for non-idempotent operations. If retries are possible only for GET-like operations, an HTTP method should be part of the typed builder state.

## Multi-phase builder

A connection string may require authentication in different phases:

```rust
struct Unconfigured;
struct AddressSet;

struct ConnectionBuilder<S> {
    address: Option<String>,
    state: std::marker::PhantomData<S>,
}

impl ConnectionBuilder<Unconfigured> {
    fn new() -> Self {
        Self { address: None, state: std::marker::PhantomData }
    }

    fn address(self, address: impl Into<String>) -> ConnectionBuilder<AddressSet> {
        ConnectionBuilder { address: Some(address.into()), state: std::marker::PhantomData }
    }
}

impl ConnectionBuilder<AddressSet> {
    fn connect(self) -> Result<String, &'static str> {
        let address = self.address.unwrap();
        if address.is_empty() { Err("empty address") } else { Ok(address) }
    }
}

fn main() {
    let connection = ConnectionBuilder::new()
        .address("localhost:5432")
        .connect()
        .unwrap();
    println!("{connection}");
}
```

This is no longer a conventional setter builder. It is a small protocol that makes required phases explicit.

## When a builder is wrong

- The object has two or three required fields and no complex validation.
- Every field is set in every call, making a struct literal clearer.
- A constructor can return `Result` and document all validity.
- The builder exists only because a function has too many arguments; split the responsibility instead.
- The builder clones hidden mutable state.

## Trade-offs

Builder APIs reduce call-site ambiguity and can validate. They add types and code. Runtime validation is easier to evolve, while type-state APIs can make state transitions impossible to misuse but may expose implementation types in public signatures.

## Common mistakes

- Using setters that silently overwrite values.
- Returning partially constructed objects.
- Validating external input in `build()` but never at the network boundary.
- Hiding required state behind defaults.
- Offering both typed and runtime-required fields inconsistently.

## Exercises

1. Add a required idempotency mode to the request builder.
2. Create a `CircleBuilder` that rejects invalid radius.
3. Implement a compile-time builder for a document with required title and body.
4. Compare `Request::new(url)` and `RequestBuilder` for readability.
5. Write tests for both invalid runtime state and impossible compile-time state.

## Chapter summary

Builder is useful when construction is complex or staged. Rust constructors, result types, and type-state APIs can validate different kinds of requirements. Runtime validation handles external configuration; compile-time state prevents missing required phases. Choose the cheapest mechanism that expresses the invariant.

## Further reading

- Effective Java item on builders.
- Rust type-state pattern.
- Phantom types and compile-time-validated APIs in Chapters 51 and 52.
