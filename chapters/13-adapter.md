# Chapter 13

# Adapter: Making Interfaces Collaborate

## Learning objectives

By the end of this chapter, you should be able to:

- Recognize incompatible interfaces between existing components.
- Explain the roles of the target, adaptee, adapter, and client.
- Implement adapters using Rust traits, wrapper structs, and functions.
- Translate data, operations, and errors across boundaries.
- Understand ownership and lifetime decisions when adapting external APIs.
- Distinguish object adapters from other forms of adaptation.
- Decide when an adapter is useful and when a direct dependency is simpler.

## 1. The problem: the billing service cannot speak SMTP

Imagine an application that processes payments and sends receipts after successful transactions.

The billing domain needs a notification capability. It should be able to request that a receipt be delivered without knowing how that delivery happens.

An existing email library, however, exposes an interface designed around email transport:

```rust
struct SmtpLibrary;

impl SmtpLibrary {
    fn send_html(
        &self,
        address: &str,
        subject: &str,
        html: &str,
    ) -> Result<(), &'static str> {
        println!("SMTP to {address}: {subject}: {html}");
        Ok(())
    }
}
```

The library expects three separate pieces of information:

- A recipient address.
- An email subject.
- An HTML document.

The billing domain works with a different concept: a receipt.

It should not need to know how to construct HTML or which method the SMTP library exposes.

We can define the capability the billing service actually needs:

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Receipt {
    customer_email: String,
    amount_cents: u64,
}

trait ReceiptNotifier {
    fn notify(&self, receipt: &Receipt) -> Result<(), &'static str>;
}
```

The domain now depends on `ReceiptNotifier`, not on `SmtpLibrary`.

But the SMTP library does not implement this trait. Its interface is incompatible with the one required by the billing service.

We need something that connects the two.

That is the purpose of the **Adapter pattern**.

## 2. What is the Adapter pattern?

Adapter is a structural design pattern that allows two components with incompatible interfaces to collaborate.

Instead of changing the existing component or forcing the client to understand its interface, an adapter translates between them.

The pattern has four important roles:

| Role | Responsibility |
|---|---|
| Target | The interface the client expects |
| Adaptee | The existing component with an incompatible interface |
| Adapter | Translates the target interface into operations supported by the adaptee |
| Client | Uses the target interface without depending directly on the adaptee |

In our example:

- `ReceiptNotifier` is the target.
- `SmtpLibrary` is the adaptee.
- `SmtpReceiptNotifier` will be the adapter.
- The billing service is the client.

The adapter implements the interface the client needs and internally uses the interface the existing library provides.

This lets the two components collaborate without requiring either one to adopt the other's design.

## 3. Implementing an object adapter in Rust

A common Rust implementation uses a wrapper struct that owns or borrows the existing component.

```rust
struct SmtpReceiptNotifier {
    smtp: SmtpLibrary,
}

impl ReceiptNotifier for SmtpReceiptNotifier {
    fn notify(&self, receipt: &Receipt) -> Result<(), &'static str> {
        let subject = "Payment receipt";

        let html = format!(
            "<p>Paid {} cents</p>",
            receipt.amount_cents
        );

        self.smtp.send_html(
            &receipt.customer_email,
            subject,
            &html,
        )
    }
}
```

The adapter translates a domain-level operation into an SMTP-specific operation.

The caller only needs to know about `ReceiptNotifier`.

```rust
fn complete_payment<N: ReceiptNotifier>(
    notifier: &N,
    receipt: Receipt,
) {
    notifier
        .notify(&receipt)
        .expect("receipt must be sent");
}
```

Usage:

```rust
fn main() {
    let notifier = SmtpReceiptNotifier {
        smtp: SmtpLibrary,
    };

    let receipt = Receipt {
        customer_email: "ada@example.com".to_owned(),
        amount_cents: 4_995,
    };

    complete_payment(&notifier, receipt);
}
```

The billing service does not construct HTML, call `send_html`, or understand SMTP.

It requests a notification through its target interface.

The adapter owns the translation.

### What exactly is being adapted?

Notice that the adapter does more than rename a method.

It performs several transformations:

1. Converts a `Receipt` into the arguments required by the email library.
2. Chooses an email subject.
3. Formats receipt information as HTML.
4. Calls the adaptee's `send_html` method.
5. Returns the result through the domain-facing interface.

The client sees one domain operation. The adapter handles the differences between the two interfaces.

That is the important design boundary.

## 4. Why not depend directly on the external library?

We could write the billing service like this:

```rust
fn complete_payment(
    smtp: &SmtpLibrary,
    receipt: Receipt,
) {
    let subject = "Payment receipt";

    let html = format!(
        "<p>Paid {} cents</p>",
        receipt.amount_cents
    );

    smtp.send_html(
        &receipt.customer_email,
        subject,
        &html,
    ).expect("receipt must be sent");
}
```

This is perfectly possible, but it introduces a dependency from the billing workflow to the SMTP interface.

Now the billing code knows:

- Which email library is used.
- Which method sends messages.
- Which arguments the method requires.
- How the receipt should be formatted as HTML.

If the application switches to another email provider, the billing service may need to change.

An adapter provides a boundary where those differences can be handled.

The domain can retain its own vocabulary and the external library can retain its own vocabulary.

### The adapter is not the dependency inversion principle itself

Adapter and Dependency Inversion are related, but they describe different things.

Dependency Inversion is a design principle concerning the direction of dependencies.

Adapter is a structural pattern for translating one interface into another.

In this example:

- The domain defines the capability it needs.
- The external library provides a different capability.
- The adapter implements the domain-facing interface using the external library.

The design follows dependency inversion, and the adapter connects the two sides.

This distinction matters because not every adapter necessarily implements a domain-owned interface. An adapter can also translate between two external protocols, two data formats, or two libraries.

## 5. Adapting existing libraries without modifying them

A major reason to use Adapter is that the adaptee may be outside our control.

It could be:

- A third-party crate.
- A legacy library.
- An operating-system API.
- A network service client.
- A hardware interface.
- An internal component whose interface cannot be changed safely.

Rust's orphan rules also influence how we approach this.

We generally cannot implement an arbitrary external trait for an arbitrary external type when neither the trait nor the type belongs to our crate.

For example, if a third-party crate defines both a client type and a trait, we cannot freely add an implementation of that trait for that client type in our application.

A local wrapper gives us a type we own.

We can implement our local target trait for that wrapper and delegate operations to the external client.

This is one reason wrapper-based adapters are particularly natural in Rust.

## 6. Function objects as adapters

A separate struct is not always necessary.

Sometimes an existing function or closure already performs the operation we need, but its signature differs from the target interface.

Rust can adapt such behaviour using a closure-backed wrapper.

```rust
struct ClosureNotifier<F>(F);

impl<F> ReceiptNotifier for ClosureNotifier<F>
where
    F: Fn(&Receipt) -> Result<(), &'static str>,
{
    fn notify(&self, receipt: &Receipt) -> Result<(), &'static str> {
        (self.0)(receipt)
    }
}
```

A helper can construct the wrapper:

```rust
fn adapt_notifier<F>(callback: F) -> ClosureNotifier<F>
where
    F: Fn(&Receipt) -> Result<(), &'static str>,
{
    ClosureNotifier(callback)
}
```

Usage:

```rust
fn main() {
    let notifier = adapt_notifier(|receipt: &Receipt| {
        println!(
            "Sending receipt to {} for {} cents",
            receipt.customer_email,
            receipt.amount_cents
        );

        Ok(())
    });

    let receipt = Receipt {
        customer_email: "ada@example.com".to_owned(),
        amount_cents: 4_995,
    };

    notifier.notify(&receipt).unwrap();
}
```

The closure is wrapped in a type that implements the target trait.

This is useful for:

- Small integrations.
- Tests.
- Callback-based APIs.
- Lightweight conversions between function signatures and trait-based interfaces.

However, a dedicated adapter struct is usually clearer when the integration has configuration, lifecycle state, multiple operations, or substantial translation logic.

### Choosing a closure trait

The example uses `Fn`, which allows the callback to be invoked through a shared reference.

Rust also provides:

- `Fn`: callable through a shared reference.
- `FnMut`: callable through a mutable reference.
- `FnOnce`: consumes the closure when called.

If an adapter needs to mutate captured state, `FnMut` may be appropriate.

If it needs to consume a captured value, `FnOnce` may be appropriate.

The choice should reflect the behaviour the adapter requires rather than being selected arbitrarily.

## 7. Adapting errors

One of the most valuable responsibilities of an adapter is translating errors.

External libraries often expose errors that are meaningful to their own implementation but not necessarily to the domain.

For example, an SMTP library might return:

```rust
enum SmtpError {
    AddressRejected,
    ConnectionLost,
}
```

The billing application may not need to understand those exact provider-level errors.

It may only need to distinguish between an invalid recipient and a temporary delivery failure.

We can define a domain-facing error:

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
enum NotificationError {
    InvalidRecipient,
    ProviderUnavailable,
}
```

The target interface now uses that error:

```rust
trait NotificationPort {
    fn notify(
        &self,
        receipt: &Receipt,
    ) -> Result<(), NotificationError>;
}
```

The adaptee can retain its own interface:

```rust
struct SmtpAdapter;

impl SmtpAdapter {
    fn send(&self, _receipt: &Receipt) -> Result<(), SmtpError> {
        Ok(())
    }
}
```

The adapter translates the errors:

```rust
impl NotificationPort for SmtpAdapter {
    fn notify(
        &self,
        receipt: &Receipt,
    ) -> Result<(), NotificationError> {
        self.send(receipt).map_err(|error| match error {
            SmtpError::AddressRejected => {
                NotificationError::InvalidRecipient
            }

            SmtpError::ConnectionLost => {
                NotificationError::ProviderUnavailable
            }
        })
    }
}
```

Now the domain can make decisions without depending on SMTP-specific error types.

For example:

- An invalid recipient may require correcting customer information.
- A temporary provider failure may justify a retry.
- A permanent failure may require recording an unsuccessful notification.

### Do not erase useful error information

Error translation should not mean discarding every detail.

Sometimes the domain needs a category, while logs and diagnostics still need the original provider error.

A richer error can preserve both:

```rust
#[derive(Debug)]
enum NotificationError {
    InvalidRecipient,
    ProviderUnavailable,
    Unexpected(String),
}
```

The adapter can map known errors into domain categories and preserve a diagnostic description for unexpected failures.

In a production application, it may be preferable to use a structured error type or an error-handling crate rather than storing arbitrary strings.

The goal is to expose meaningful errors without leaking unnecessary provider details into the domain.

## 8. Adapting data formats and types

Adapters are not limited to method calls.

They can also translate data representations.

Imagine a legacy system that returns customer identifiers as strings:

```rust
struct LegacyRecord {
    raw: String,
}
```

The domain uses a dedicated identifier type:

```rust
#[derive(Debug, PartialEq, Eq)]
struct CustomerId(u64);
```

The external representation and the domain representation are different.

An adapter can perform the conversion:

```rust
fn adapt_customer_id(
    record: &LegacyRecord,
) -> Result<CustomerId, &'static str> {
    record
        .raw
        .parse::<u64>()
        .map(CustomerId)
        .map_err(|_| "invalid customer ID")
}
```

The domain receives a validated numeric identifier instead of repeatedly parsing strings.

This is useful when integrating:

- Legacy databases.
- External APIs.
- Serialized messages.
- Third-party SDKs.
- Systems with inconsistent naming or representation conventions.

The adapter establishes a boundary between external representation and internal domain types.

### Newtypes as domain boundaries

The `CustomerId` type is a newtype: a wrapper around another type that gives it a distinct meaning.

It prevents an arbitrary string or number from being treated as a customer identifier without going through the intended conversion.

A useful adapter often combines conversion functions with domain-specific types.

However, a newtype alone is not necessarily an adapter. It becomes part of an adapter design when it participates in translating an existing interface or representation into one expected by another component.

## 9. Adapting iterators

Rust's iterator system offers another useful example.

Suppose an external system returns records in an encoded form:

```rust
struct LegacyRecord {
    raw: String,
}
```

The application wants to consume customer identifiers as:

```rust
Iterator<Item = Result<CustomerId, &'static str>>
```

We can adapt the iterator:

```rust
fn adapt_records(
    records: impl Iterator<Item = LegacyRecord>,
) -> impl Iterator<Item = Result<CustomerId, &'static str>> {
    records.map(|record| {
        record
            .raw
            .parse::<u64>()
            .map(CustomerId)
            .map_err(|_| "invalid customer ID")
    })
}
```

Usage:

```rust
fn main() {
    let records = vec![
        LegacyRecord {
            raw: "42".to_owned(),
        },
        LegacyRecord {
            raw: "x".to_owned(),
        },
    ];

    for record in adapt_records(records.into_iter()) {
        println!("{:?}", record);
    }
}
```

The adapter converts each legacy record into a domain result.

Notice that `map` is lazy.

The parsing operation occurs when the returned iterator is consumed, not when `adapt_records` is called.

This is an important property of Rust iterators.

The adapter does not need to allocate a new collection just to change the representation of each item.

It can translate values as they flow through the iterator.

## 10. Ownership and borrowing across adapter boundaries

Adapters frequently sit between systems with different ownership models.

Consider an external API that exposes a borrowed byte slice:

```rust
struct ExternalRow<'a> {
    bytes: &'a [u8],
}
```

The domain wants a customer name represented as a `String`.

We can adapt the borrowed data into an owned value:

```rust
fn adapt_name(
    row: &ExternalRow<'_>,
) -> Result<String, &'static str> {
    std::str::from_utf8(row.bytes)
        .map(str::to_owned)
        .map_err(|_| "invalid UTF-8")
}
```

This operation performs two conversions:

1. It interprets the bytes as UTF-8.
2. It creates an owned `String`.

The returned value can outlive the external row because it owns its contents.

### Why not always return a reference?

A borrowed `&str` could avoid an allocation:

```rust
fn adapt_name_borrowed<'a>(
    row: &'a ExternalRow<'_>,
) -> Result<&'a str, &'static str> {
    std::str::from_utf8(row.bytes)
        .map_err(|_| "invalid UTF-8")
}
```

This is useful when the caller only needs temporary access to the data.

But the returned reference cannot outlive the data it points to.

If the application needs to store the name independently, an owned `String` is more appropriate.

### Ownership is part of the adapter contract

When designing an adapter, ask:

- Does the external library own the returned data?
- Is the data borrowed from a temporary buffer?
- Can the caller retain it after the external object is dropped?
- Should the adapter copy the data?
- Can the adapter safely return a reference?
- Does the external resource need to remain alive?

These decisions are not implementation details that can be ignored.

They determine whether the adapter exposes a safe and usable interface.

## 11. Adapters around stateful resources

Some external APIs represent long-lived resources rather than simple functions.

For example:

- Database clients.
- Network connections.
- File handles.
- Message consumers.
- Hardware devices.

An adapter may need to own such a resource and manage its lifecycle.

Consider a simplified storage library:

```rust
struct LegacyStore {
    connected: bool,
}

impl LegacyStore {
    fn read_text(&self, key: &str) -> Result<String, &'static str> {
        if !self.connected {
            return Err("not connected");
        }

        Ok(format!("value for {key}"))
    }
}
```

The application wants a smaller storage capability:

```rust
trait TextStore {
    fn get(&self, key: &str) -> Result<String, &'static str>;
}
```

An adapter can wrap the legacy store:

```rust
struct LegacyStoreAdapter {
    store: LegacyStore,
}

impl TextStore for LegacyStoreAdapter {
    fn get(&self, key: &str) -> Result<String, &'static str> {
        self.store.read_text(key)
    }
}
```

The application can now depend on `TextStore`.

The adapter hides the external method name and provides the interface expected by the application.

In a real implementation, the adapter may also need to:

- Establish a connection.
- Reconnect after failures.
- Translate query errors.
- Convert data formats.
- Manage transactions.
- Ensure that resources are released correctly.

These responsibilities should be added only when they belong to the integration boundary.

An adapter should not become an unrelated application service containing every operation that happens to use the external library.

## 12. Object adapters and class adapters

Traditional descriptions of Adapter distinguish two common forms.

### Object adapter

An object adapter contains a reference to or ownership of the adaptee and delegates operations to it.

Conceptually:

```text
Client
  |
  v
Target interface
  |
  v
Adapter
  |
  v
Adaptee
```

Our `SmtpReceiptNotifier` is an object adapter.

It contains an `SmtpLibrary` and calls its methods.

This is a natural approach in Rust because composition and delegation are common ways to structure behaviour.

### Class adapter

A class adapter uses inheritance to combine the target interface and adaptee implementation.

Traditional class-based languages can sometimes inherit from the adaptee and implement the target interface in the same class.

Rust does not have class inheritance.

It generally expresses the same design intent through:

- Wrapper structs.
- Trait implementations.
- Composition.
- Generic parameters.
- Conversion functions.

The absence of class inheritance does not prevent the Adapter pattern from being implemented.

The important part is the translation between interfaces, not the inheritance mechanism used by a particular language.

## 13. Adapters versus conversion functions

Not every interface conversion requires a wrapper struct or a trait.

Sometimes a simple function is sufficient.

For example:

```rust
fn parse_customer_id(raw: &str) -> Result<CustomerId, &'static str> {
    raw.parse::<u64>()
        .map(CustomerId)
        .map_err(|_| "invalid customer ID")
}
```

This function translates one representation into another.

It may be all the application needs.

A trait-based adapter becomes useful when:

- The client expects a particular trait.
- Multiple implementations must be interchangeable.
- The adapter owns state.
- Several operations need translation.
- The integration needs configuration or lifecycle management.

The choice should follow the design requirement.

Do not introduce a wrapper type merely because a design pattern has a named implementation form.

## 14. Adapter versus Facade

Adapter and Facade are sometimes confused because both can wrap existing components.

Their intentions are different.

| Adapter | Facade |
|---|---|
| Makes an incompatible interface usable | Provides a simpler interface to a subsystem |
| Translates between expected and existing contracts | Coordinates or hides subsystem complexity |
| Often focuses on one component boundary | Often coordinates several components |
| Preserves the target contract expected by a client | Introduces a convenient higher-level interface |

Imagine a media application.

An Adapter might convert an external audio decoder's interface into the application's `AudioDecoder` trait.

A Facade might provide one operation called `play_media()` that coordinates file loading, decoding, buffering, and output.

Both can use composition, but they solve different problems.

A Facade does not necessarily translate an incompatible interface. An Adapter does not necessarily simplify an entire subsystem.

## 15. Adapter versus Bridge

Adapter and Bridge both involve interfaces and composition, but their design pressures are different.

**Adapter** is usually introduced because two existing components need to collaborate despite incompatible interfaces.

**Bridge** is introduced when two dimensions of variation should evolve independently.

For example:

- Adapter: convert a legacy payment provider's interface into the payment interface an application expects.
- Bridge: design a notification abstraction that can evolve independently from its delivery mechanisms.

Adapter reconciles an existing mismatch.

Bridge separates responsibilities to avoid coupling two independent dimensions of a design.

Chapter 14 explores Bridge in detail.

## 16. When should you use Adapter?

An adapter is useful when:

- An external API does not match the interface your application needs.
- A legacy component must remain unchanged.
- A provider-specific interface should be hidden behind a stable boundary.
- External errors need to become domain-level errors.
- Data representations need conversion.
- A component needs to integrate with a trait expected by another component.
- Testing requires replacing a difficult external dependency with a simpler implementation.

Consider an application that integrates with three payment providers.

Each provider exposes different methods, error types, and data structures.

The application could write provider-specific logic throughout its billing workflow.

Alternatively, it could define a common target interface and implement one adapter for each provider.

The billing workflow then depends on the target interface rather than the individual provider APIs.

This makes provider substitution and testing easier.

### When an adapter is unnecessary

An adapter may add unnecessary complexity when:

- The existing interface already matches the required interface.
- A direct function call is sufficient.
- The wrapper only renames a method without providing meaningful separation.
- The adaptee is internal and can be redesigned cleanly.
- The application will never benefit from a separate boundary.
- The wrapper introduces more indirection than the integration warrants.

A one-line forwarding wrapper is not automatically a useful abstraction.

It should have a reason to exist.

## 17. Common mistakes

### 1. Exposing external types through the target interface

If the domain-facing trait returns SMTP-specific errors, the adapter has not fully isolated the external protocol.

Translate errors when the domain needs a different contract.

### 2. Making the adapter responsible for unrelated business logic

The adapter should translate between interfaces.

It should not become the place where payment policy, customer eligibility, or unrelated workflow decisions are implemented.

### 3. Translating every external error into one generic error

This hides useful distinctions.

A retryable connection failure and an invalid recipient may require different responses.

Preserve meaningful categories.

### 4. Returning borrowed external memory without considering its lifetime

A reference is only valid while its underlying data remains alive.

If the domain needs independent ownership, return an owned value.

### 5. Hiding network failures behind `Option`

`None` usually communicates absence.

It does not explain whether a request failed because of a timeout, invalid input, authentication, or a missing record.

Use `Result` when failure information matters.

### 6. Assuming every wrapper is an adapter

A wrapper can provide logging, caching, access control, or a simplified API.

The Adapter pattern specifically addresses interface incompatibility.

### 7. Building an abstraction before identifying the mismatch

First understand what the client needs and what the adaptee actually provides.

Only then define the translation.

## Exercises

1. **Weather API:** An external weather client returns temperatures as strings in Fahrenheit. Design a `TemperatureLookup` trait that returns a domain-specific temperature value in Celsius. Implement an adapter that performs the conversion.

2. **Payment provider:** Design a target payment interface and an adapter around a hypothetical external payment SDK. Map provider errors into retryable and non-retryable domain errors.

3. **Legacy records:** Adapt a legacy iterator of string identifiers into an iterator returning `Result<CustomerId, ParseError>`.

4. **Closure adapter:** Implement a closure-backed adapter for a notification trait. Explain when `Fn`, `FnMut`, or `FnOnce` would be appropriate.

5. **Ownership boundary:** An external library returns a borrowed byte slice from an internal buffer. Design an adapter that returns an owned domain value. Explain why the ownership conversion is necessary.

6. **Resource lifecycle:** An external database client requires explicit connection and disconnection. Design an adapter that owns the client and exposes a smaller repository interface. Identify which component should control its lifecycle.

7. **Architecture review:** An application uses three payment providers with different APIs. Propose a target interface and explain how provider-specific adapters would allow the billing workflow to remain independent of those APIs.

## Chapter summary

Adapter makes incompatible interfaces collaborate without requiring the existing components to adopt the same design.

Its core structure consists of:

- **Target:** the interface the client expects.
- **Adaptee:** the existing component with a different interface.
- **Adapter:** the component that translates between them.
- **Client:** the component that uses the target interface.

In Rust, adapters commonly use wrapper structs, trait implementations, composition, closures, and conversion functions.

A good adapter may translate method calls, data formats, error types, and ownership boundaries.

The most important architectural responsibility is keeping the translation at the boundary. The domain should not need to understand external protocols, provider-specific types, or legacy representations.

Adapter is useful when a genuine mismatch exists. If a direct function or a simpler interface already solves the problem, introducing an adapter only adds unnecessary indirection.

## Further reading

- *Design Patterns: Elements of Reusable Object-Oriented Software* — Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides (Adapter).
- [The Rust Book — Traits](https://doc.rust-lang.org/book/ch10-02-traits.html).
- [The Rust Reference — Implementations](https://doc.rust-lang.org/reference/items/implementations.html).
- [Rust standard library — Iterator](https://doc.rust-lang.org/std/iter/trait.Iterator.html).
- [Rust standard library — From and Into](https://doc.rust-lang.org/std/convert/trait.From.html).
- Chapter 6: Interfaces, Dependency Inversion, and Dependency Injection.
- Chapter 38: Hexagonal Architecture and Ports/Adapters.