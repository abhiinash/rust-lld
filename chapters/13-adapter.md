# Chapter 13

# Adapter: Making Interfaces Collaborate

## Learning objectives

- identify incompatible component interfaces;
- design adapters that translate behavior, types, and errors;
- separate domain ports from external protocols;
- decide between traits, wrapper structs, and functions;
- avoid adapters that leak transport details into the domain.

## The billing service cannot speak SMTP

A domain service needs a `ReceiptNotifier` capability. An existing email library exposes a client with `send_html(address: &str, subject: &str, html: &str)`. The domain service should not know HTML, SMTP, or a provider-specific response.

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Receipt {
    customer_email: String,
    amount_cents: u64,
}

trait ReceiptNotifier {
    fn notify(&self, receipt: &Receipt) -> Result<(), &'static str>;
}

struct SmtpLibrary;

impl SmtpLibrary {
    fn send_html(&self, address: &str, subject: &str, html: &str) -> Result<(), &'static str> {
        println!("SMTP to {address}: {subject}: {html}");
        Ok(())
    }
}

struct SmtpReceiptNotifier {
    smtp: SmtpLibrary,
}

impl ReceiptNotifier for SmtpReceiptNotifier {
    fn notify(&self, receipt: &Receipt) -> Result<(), &'static str> {
        let subject = "Payment receipt";
        let html = format!("<p>Paid {} cents</p>", receipt.amount_cents);
        self.smtp.send_html(&receipt.customer_email, subject, &html)
    }
}

fn complete_payment<N: ReceiptNotifier>(notifier: &N, receipt: Receipt) {
    notifier.notify(&receipt).expect("receipt must be sent");
}

fn main() {
    complete_payment(&SmtpReceiptNotifier { smtp: SmtpLibrary }, Receipt {
        customer_email: "ada@example.com".to_owned(),
        amount_cents: 4_995,
    });
}
```

The wrapper adapts a domain-oriented method to an external library. It owns protocol details and leaves receipt handling independent.

## Adapter versus direct dependency

An adapter is justified if:

- an external interface has incompatible types or operations;
- the domain can use a smaller capability;
- provider substitution or testing depends on a stable boundary;
- error mapping is more than a direct `?` conversion.

A one-line wrapper around an internal API is likely not an adapter. It may simply rename a method.

## Function objects as adapters

A closure can adapt a function without a struct:

```rust
fn adapt_notifier<F>(callback: F) -> impl ReceiptNotifier
where
    F: Fn(&Receipt) -> Result<(), &'static str>,
{
    ClosureNotifier(callback)
}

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

This is useful for test doubles and small callbacks. A struct is better when the external client has lifecycle state or configuration.

## Error adaptation

Adapter code should translate provider errors into domain-visible categories:

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
enum NotificationError {
    InvalidRecipient,
    ProviderUnavailable,
}

trait NotificationPort {
    fn notify(&self, receipt: &Receipt) -> Result<(), NotificationError>;
}

enum SmtpError {
    AddressRejected,
    ConnectionLost,
}

struct SmtpAdapter;

impl SmtpAdapter {
    fn send(&self, _receipt: &Receipt) -> Result<(), SmtpError> {
        Ok(())
    }
}

impl NotificationPort for SmtpAdapter {
    fn notify(&self, receipt: &Receipt) -> Result<(), NotificationError> {
        self.send(receipt).map_err(|error| match error {
            SmtpError::AddressRejected => NotificationError::InvalidRecipient,
            SmtpError::ConnectionLost => NotificationError::ProviderUnavailable,
        })
    }
}
```

The domain can now decide whether to retry or reject a recipient. It does not receive provider-specific status codes.

## Adapting collections and iterators

An external API may return an iterator of encoded records. An adapter can decode them for domain callers:

```rust
struct LegacyRecord { raw: String }

#[derive(Debug, PartialEq, Eq)]
struct CustomerId(u64);

fn adapt_records(records: impl Iterator<Item = LegacyRecord>) -> impl Iterator<Item = Result<CustomerId, &'static str>> {
    records.map(|record| record.raw.parse::<u64>()
        .map(CustomerId)
        .map_err(|_| "invalid customer ID"))
}

fn main() {
    let records = vec![LegacyRecord { raw: "42".to_owned() }, LegacyRecord { raw: "x".to_owned() }];
    for record in adapt_records(records.into_iter()) {
        println!("{:?}", record);
    }
}
```

The iterator adapter is lazy. Parsing and errors occur as the caller consumes records.

## Ownership and borrowing

The adapter should return owned domain values when they outlive external buffers:

```rust
struct ExternalRow<'a> { bytes: &'a [u8] }

fn adapt_name(row: &ExternalRow) -> Result<String, &'static str> {
    std::str::from_utf8(row.bytes)
        .map(str::to_owned)
        .map_err(|_| "invalid UTF-8")
}
```

Returning `&str` is fine only if the external record remains alive for the caller's lifetime. Domain ownership should be explicit.

## Java comparison

Java often uses an adapter class implementing a target interface and wrapping an adaptee object. Rust uses trait implementation on a wrapper, but an extension trait or conversion function may suffice. The adapter is an ownership boundary, not a required inheritance pattern.

## Common mistakes

- Making the adapter expose its SMTP or SDK types.
- Translating every provider status directly into a domain enum.
- Returning borrowed external memory as a stable domain value.
- Hiding network failure behind `Option`.
- Creating adapters around APIs that do not require incompatibility translation.

## Exercises

1. Adapt an HTTP weather API to a `TemperatureLookup` trait.
2. Map external error categories into retryable and fatal types.
3. Adapt a legacy iterator to `Iterator<Item = Result<CustomerId, ParseError>>`.
4. Build a closure-based notification adapter.
5. Explain the ownership of strings crossing the adapter boundary.

## Chapter summary

Adapter reconciles an existing implementation with a capability needed by the domain. Rust wrappers implement a target trait while forwarding or converting calls. Good adapters translate types, protocols, and errors while keeping provider details out of core logic.

## Further reading

- Gang of Four Adapter.
- Hexagonal architecture and ports/adapters in Chapter 38.
- Iterator adapters in the Rust standard library.
