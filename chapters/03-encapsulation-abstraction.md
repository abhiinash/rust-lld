# Chapter 3

# Encapsulation, Abstraction, and Information Hiding

## Learning objectives

- distinguish an implementation detail from a public capability;
- use constructors and private fields to enforce domain invariants;
- recognize leakage through getters and public representations;
- choose abstractions based on stable behavior rather than implementation names;
- design domain boundaries for parsing and validation.

## The account object that accepts impossible states

A bank model begins with an `Account { balance_cents: i64 }`. Every feature is easy: deposit adds a number, withdraw subtracts a number, and tests compare balances. Complexity arrives because negative balances, currency mismatches, and closed accounts are represented in the same mutable field.

```rust
struct Account {
    currency: String,
    balance_cents: i64,
    closed: bool,
}

fn withdraw(account: &mut Account, amount_cents: i64) -> bool {
    if account.closed || amount_cents <= 0 {
        return false;
    }
    if account.balance_cents < amount_cents {
        return false;
    }

    account.balance_cents -= amount_cents;
    true
}
```

Every caller must remember the closed and balance rules. Encapsulation is an answer: make invalid transitions difficult or impossible, and state the valid operations at the account boundary.

## Newtype-based invariants

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Money(i64);

impl Money {
    fn cents(value: i64) -> Result<Self, &'static str> {
        if value < 0 { Err("money cannot be negative") } else { Ok(Self(value)) }
    }

    fn checked_sub(self, amount: Self) -> Option<Self> {
        self.0.checked_sub(amount.0).and_then(|value| {
            (value >= 0).then_some(Self(value))
        })
    }

    fn cents_value(self) -> i64 { self.0 }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct OpenAccount {
    id: u64,
    balance: Money,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum Account {
    Open(OpenAccount),
    Closed { id: u64 },
}

impl Account {
    fn open(id: u64, opening_balance: i64) -> Result<Self, &'static str> {
        Ok(Self::Open(OpenAccount {
            id,
            balance: Money::cents(opening_balance)?,
        }))
    }

    fn withdraw(&mut self, amount: i64) -> Result<i64, &'static str> {
        let amount = Money::cents(amount)?;
        match self {
            Account::Open(open) => {
                open.balance = open.balance.checked_sub(amount)
                    .ok_or("insufficient funds")?;
                Ok(open.balance.cents_value())
            }
            Account::Closed { .. } => Err("account is closed"),
        }
    }
}
```

The account stores only the states the domain permits: open or closed. `Money` rejects negative storage. External parsing may still produce invalid input, but invalid values do not escape the constructors.

## Encapsulation is not secrecy

Private fields can hide implementation. Public methods expose capabilities. A method named `set_balance` provides almost no domain meaning. `deposit`, `withdraw`, and `close` explain permitted transitions.

Rust also lets a module keep fields private while exposing a public type:

```rust
mod account {
    #[derive(Debug, Clone, PartialEq, Eq)]
    pub struct Account {
        id: u64,
        balance_cents: i64,
    }

    impl Account {
        pub fn open(id: u64, balance_cents: i64) -> Result<Self, &'static str> {
            if balance_cents < 0 {
                Err("opening balance cannot be negative")
            } else {
                Ok(Self { id, balance_cents })
            }
        }

        pub fn id(&self) -> u64 { self.id }
        pub fn balance_cents(&self) -> i64 { self.balance_cents }
    }
}

fn main() {
    let account = account::Account::open(100, 2_000).unwrap();
    println!("account {} has {} cents", account.id(), account.balance_cents());
}
```

The getters are only meaningful if callers genuinely need read access. If callers use fields only for rendering or serialization, a domain-specific view or serialization implementation may be a better boundary.

## Abstraction is a smaller description

A good abstraction describes a capability, not a mechanism. `EmailSender::send` is clearer than `SmtpConnection::open_socket_write_headers_and_send`. The abstraction hides transport details while retaining a meaningful operation.

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Message {
    recipient: String,
    subject: String,
    body: String,
}

trait MessageSender {
    fn send(&self, message: &Message) -> Result<(), &'static str>;
}

struct RecordingSender {
    sent: std::sync::Mutex<Vec<Message>>,
}

impl MessageSender for RecordingSender {
    fn send(&self, message: &Message) -> Result<(), &'static str> {
        self.sent.lock().unwrap().push(message.clone());
        Ok(())
    }
}
```

The `Message` type also makes a postal address and email address a policy question rather than an accidental string. A real abstraction might validate address formatting before constructing the message.

## Information leakage

A type leaks information when callers need to know details that should be hidden. A `Vec<Order>` return value is a collection implementation choice. If the caller only needs to iterate, `impl Iterator<Item = &Order>` may communicate less. If callers need len and index access, the concrete collection may be the intended contract.

Avoid exposing mutable internals as a convenience:

```rust
mod cache {
    use std::collections::HashMap;

    pub struct Cache {
        entries: HashMap<String, String>,
    }

    impl Cache {
        pub fn new() -> Self { Self { entries: HashMap::new() } }
        pub fn insert(&mut self, key: String, value: String) {
            self.entries.insert(key, value);
        }
        pub fn get(&self, key: &str) -> Option<&str> {
            self.entries.get(key).map(String::as_str)
        }
    }
}
```

The caller receives a borrowed string instead of a mutable handle to the map. Internally, the hash map can be replaced by another implementation without changing `get` and `insert`.

## Parsing at the boundary

Parse external strings once and retain validated values:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct CustomerId(u64);

#[derive(Debug, PartialEq, Eq)]
enum ParseCustomerIdError {
    Empty,
    NotNumeric,
}

impl CustomerId {
    fn parse(value: &str) -> Result<Self, ParseCustomerIdError> {
        if value.is_empty() { return Err(ParseCustomerIdError::Empty); }
        let id = value.parse::<u64>().map_err(|_| ParseCustomerIdError::NotNumeric)?;
        Ok(Self(id))
    }
}
```

Inside the domain, `CustomerId` carries the promise of successful parsing. It does not mean every numeric ID exists; existence is a separate database question.

## Common mistakes

- A getter for every private field creates a public field behind a method.
- Validation belongs outside a constructor only if it is an infrastructure concern rather than a domain invariant.
- Hiding a database call behind `get` gives the caller no indication that I/O and failure are involved.
- Returning mutable references can allow callers to undo encapsulation.
- Newtypes without operations may be boilerplate; add behavior that represents the domain.

## Exercises

1. Refactor a public `temperature: f64` field so negative absolute temperatures cannot be constructed.
2. Create an `EnumState` for open, suspended, and closed accounts.
3. Build a cache that exposes `get` and `insert` but not `HashMap` or mutable entries.
4. Write an email sender abstraction and a recording implementation for tests.
5. Explain the information hidden and leaked in one API from a library you use.

## Chapter summary

Encapsulation protects invariants and keeps mutation rules close to the state they govern. Abstraction describes a useful capability rather than a mechanism. Information hiding keeps unstable representations out of public protocols. Rust supports these goals through private fields, modules, constructors, enums, newtypes, traits, and borrowing.
