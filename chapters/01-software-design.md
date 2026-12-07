# Chapter 1

# Software Design Is the Management of Change

## Learning objectives

By the end of this chapter, you will be able to:

- distinguish a working program from a maintainable design;
- identify coupling, hidden assumptions, and missing abstractions in ordinary code;
- predict how a design will behave as requirements change;
- separate the problem from the implementation mechanism;
- use responsibility, information flow, and change frequency to guide decisions;
- recognize why design patterns exist and why not every repeated line of code needs one.

## A report that is not yet a system

Imagine a small Rust program used by a bicycle delivery service. Each package has an identifier, a destination zone, and a declared weight. At the end of the day, the dispatcher wants a report of the distance and fees for completed deliveries.

The first implementation is small enough to fit in one function:

```rust
#[derive(Debug)]
struct Delivery {
    id: u64,
    zone: u8,
    weight_kg: f64,
    distance_km: f64,
}

fn print_report(deliveries: &[Delivery]) {
    let mut total = 0.0;

    for delivery in deliveries {
        let fee = match delivery.zone {
            1 => 3.0 + delivery.distance_km * 0.50,
            2 => 4.0 + delivery.distance_km * 0.45,
            3 => 5.0 + delivery.distance_km * 0.60,
            _ => panic!("unknown zone"),
        };

        let heavy = delivery.weight_kg > 10.0;
        let fee = if heavy { fee + 4.0 } else { fee };

        println!(
            "{}: zone {}, {:.1} km, fee ${:.2}",
            delivery.id,
            delivery.zone,
            delivery.distance_km,
            fee
        );
        total += fee;
    }

    println!("Total: ${total:.2}");
}

fn main() {
    let deliveries = vec![
        Delivery { id: 101, zone: 1, weight_kg: 8.0, distance_km: 4.2 },
        Delivery { id: 102, zone: 2, weight_kg: 12.5, distance_km: 7.0 },
    ];

    print_report(&deliveries);
}

```

The program produces an answer. It also concentrates several kinds of decisions: zone interpretation, fee calculation, output formatting, and reporting. It works until the problem expands.

Suppose the next release introduces zone-based tax, a fuel surcharge for the rest of the week, a JSON invoice for the accounting system, and a CSV export for an operations dashboard. Suppose zone 3 is split into 3A and 3B. Suppose a customer wants tax omitted while the accounting report includes it. Suppose an unusually heavy package needs a different handling fee in each city.

A programmer could amend `print_report` repeatedly. The program would remain compilable and might even pass existing tests. Yet each change would require reading a dense function and reasoning about unrelated effects. This is the practical meaning of software design: arranging responsibilities so that change is local and understandable.

## Change reveals the missing boundaries

The first clue is the `match` over zones. It hardcodes a business policy inside a reporting loop. Zone 1, zone 2, and zone 3 are not merely numbers; they represent different billing rules. The report loop should not need to know those rules merely to print a row. At the same time, every delivery is not necessarily responsible for choosing its own fee; that decision may belong to a pricing policy shared across reports.

The second clue is the use of `panic!` for an unknown zone. Panics are acceptable for an invariant violated inside a program's own assumptions, but data from the outside world is not an invariant. A zone loaded from a database or entered by an operator may be invalid. The system needs a result, not an assertion that its caller can never avoid.

The third clue is the function's direct `println!` calls. The calculation and presentation are entangled. If the terminal representation changes, the fee calculation has to be checked again. If another format is introduced, the loop may have to be copied, carrying a chance that two reports calculate totals differently.

These are design problems, even though the code is syntactically clear. The program is too easy to change in the wrong ways and too difficult to change in the right ways.

## Responsibility is about reasons to change

A responsibility is not a fuzzy wish such as “work with deliveries.” It is a coherent reason for a component to change. A delivery structure that only stores data can change when the package model changes. A pricing engine can change when the billing policy changes. A text writer can change when presentation changes. A report function can change when the report structure changes.

The key unit is not necessarily a Rust module or a trait. It is the stable set of decisions assigned to a component.

Consider this first responsibility diagram:

```mermaid
flowchart LR
    D[Delivery data] --> R[Report loop]
    R --> Z[Zone pricing rules]
    R --> P[Presentation]
    R --> T[Totals]
```

The report has every arrow leading directly to it. It is coupled to pricing, presentation, and arithmetic. A modification to any of those areas can affect the report implementation.

A more stable arrangement gives calculation and presentation separate jobs:

```mermaid
flowchart LR
    D[Delivery data] --> P[Pricing policy]
    P --> L[Line items]
    L --> R[Report renderer]
    R --> O[Output writer]
```

This does not eliminate dependencies; software cannot perform work without them. It makes the dependencies explicit and ensures that they point toward coherent responsibilities.

## Coupling is a cost, not a forbidden concept

Coupling means that one component depends on the shape or behavior of another. A Rust function that calls a hash map has to know some of the hash map's interface. A module that reads a database row has to know a database schema. There is no design with zero coupling.

The useful question is: *which kind of coupling is likely to change together?* Code that reads a file and code that parses a file often change for different reasons. Keeping them together may force file-I/O concerns into every parsing test. Separating them creates a boundary through which a `&str` or byte slice can flow.

Conversely, if two functions implement a tiny, permanent pair of operations, separating them can add complexity without reducing change. “Every concept deserves an abstraction” is a poor rule. The degree of abstraction should follow the change and the risk.

We can observe three kinds of useful coupling:

| Coupling | Typical source | Design response |
|---|---|---|
| Data coupling | A component depends on fields or representations | Use focused types and pass only needed information |
| Behavioral coupling | A component expects a particular sequence or side effect | State protocols clearly and minimize call obligations |
| Temporal coupling | A correct result depends on hidden ordering | Make ordering explicit or encode it in types |

Temporal coupling appears if a caller must call `connect`, then `authenticate`, then `send`. Documentation might describe that sequence, but it is easy for a caller to violate. A later chapter will show how a type-state design can make several of those operations possible only in the required order.

## Cohesion asks whether a unit belongs together

Cohesion describes how strongly the operations inside a component support one responsibility. A module with a delivery fee, an image resize, and a password hash is low in cohesion. The operations happen to be in the same source file, but they do not belong together in a design sense.

High cohesion does not mean that every component has exactly one function. A price calculator can contain the policies needed to calculate a price. A report renderer can contain the methods needed to render a report. The criterion is conceptual coherence.

Look again at `print_report`. It combines:

- data retrieval? none, because deliveries are already supplied;
- data interpretation: zone and weight;
- calculation: base fee, distance, weight supplement;
- formatting: report text;
- side effects: writing and updating a total.

That is low cohesion. It can be corrected incrementally without inventing a pattern name.

## Encapsulation protects invariants

An invariant is a condition that must remain true. An integer zone may allow values outside the real billing regions. A `Delivery` with public weight and zone fields could always form invalid combinations. If public fields are only ever read, encapsulation may not be important. If a component is trusted to maintain correctness, restricting construction and mutation can prevent large classes of mistakes.

Rust provides a focused way to protect a delivery region:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Zone(u8);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Kilograms(u16);

#[derive(Debug, Clone, Copy, PartialEq)]
struct Kilometers(u32);

#[derive(Debug, Clone, PartialEq)]
struct Delivery {
    id: u64,
    zone: Zone,
    weight_kg: Kilograms,
    distance_km: Kilometers,
}

impl Zone {
    fn new(value: u8) -> Result<Self, InvalidZone> {
        match value {
            1..=3 => Ok(Self(value)),
            _ => Err(InvalidZone { value }),
        }
    }
}

impl Kilograms {
    fn new(value: u16) -> Result<Self, InvalidWeight> {
        if value <= 100 {
            Ok(Self(value))
        } else {
            Err(InvalidWeight { value })
        }
    }
}

impl Kilometers {
    fn new(value: u32) -> Result<Self, InvalidDistance> {
        Ok(Self(value))
    }
}

#[derive(Debug, PartialEq)]
struct InvalidZone { value: u8 }

#[derive(Debug, PartialEq)]
struct InvalidWeight { value: u16 }

#[derive(Debug, PartialEq)]
struct InvalidDistance { value: u32 }
```

This is an example of a **newtype**: a small wrapper that gives domain meaning to a primitive value. Chapter 50 studies it in depth. Here, the important observation is that `Zone` cannot hold every `u8`; it is created through a checked constructor. The constructor moves validation to the boundary instead of duplicating it in every function.

The newtypes also make accidental use less likely. An implementation of `distance` can no longer accidentally accept a weight by position, because both types differ even if their underlying storage is numeric.

## Abstraction hides decisions behind a useful description

Abstraction does not mean “avoid concrete details.” It means choosing which details should be visible at a particular boundary. An invoice row needs the final amount, a label, and possibly tax. It does not need to know whether the amount came from zone distance, a promotion, or a courier contract.

We can extract a first-practice pricing function:

```rust
use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct MoneyMinor(u64);

impl MoneyMinor {
    fn cents(value: u64) -> Self {
        Self(value)
    }

    fn value(self) -> u64 {
        self.0
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct Zone(u8);

impl Zone {
    fn new(value: u8) -> Option<Self> {
        (1..=3).contains(&value).then_some(Self(value))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Delivery {
    id: u64,
    zone: Zone,
    weight_kg: u16,
    distance_km: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct InvoiceLine {
    delivery_id: u64,
    amount_cents: MoneyMinor,
}

trait PriceDelivery {
    fn price(&self, delivery: &Delivery) -> Result<MoneyMinor, PricingError>;
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct PricingError {
    message: String,
}

struct StandardPricing;

impl PriceDelivery for StandardPricing {
    fn price(&self, delivery: &Delivery) -> Result<MoneyMinor, PricingError> {
        let cents = match delivery.zone.0 {
            1 => 300 + delivery.distance_km as u64 * 50,
            2 => 400 + delivery.distance_km as u64 * 45,
            3 => 500 + delivery.distance_km as u64 * 60,
            _ => {
                return Err(PricingError {
                    message: format!("unsupported zone {}", delivery.zone.0),
                });
            }
        };

        let with_weight = if delivery.weight_kg > 10 {
            cents + 400
        } else {
            cents
        };

        Ok(MoneyMinor::cents(with_weight))
    }
}

fn price_deliveries(
    deliveries: &[Delivery],
    pricing: &impl PriceDelivery,
) -> Result<Vec<InvoiceLine>, PricingError> {
    deliveries
        .iter()
        .map(|delivery| {
            Ok(InvoiceLine {
                delivery_id: delivery.id,
                amount_cents: pricing.price(delivery)?,
            })
        })
        .collect()
}

fn print_invoice(lines: &[InvoiceLine]) -> String {
    let mut output = String::from("Delivery invoice\n");

    for line in lines {
        let _ = fmt::Write::write_fmt(
            &mut output,
            format_args!(
                "{}: ${:.2}\n",
                line.delivery_id,
                line.amount_cents.value() as f64 / 100.0
            ),
        );
    }

    output
}

fn main() -> Result<(), PricingError> {
    let deliveries = vec![
        Delivery { id: 101, zone: Zone::new(1).unwrap(), weight_kg: 8, distance_km: 4 },
        Delivery { id: 102, zone: Zone::new(2).unwrap(), weight_kg: 12, distance_km: 7 },
    ];

    let lines = price_deliveries(&deliveries, &StandardPricing)?;
    print!("{}", print_invoice(&lines));
    Ok(())
}
```

The report now distinguishes the *calculation of invoice lines* from their *presentation*. The `PriceDelivery` trait describes the behavior the rest of the program needs. It does not expose zones, match expressions, or weight thresholds to every caller.

This is a useful moment to avoid a common mistake. The trait is not valuable merely because it resembles an interface. It is valuable if the system has genuinely different pricing implementations or needs a boundary for testing and evolution. The trait also costs a little indirection and code to implement. It does not make the design automatically better.

## Information hiding is a local design rule

Information hiding asks components to reveal behavior while keeping implementation decisions private. In the example, `print_invoice` reveals no need to know the `StandardPricing` formula. `price_deliveries` reveals no need to know how an individual amount is represented in text.

A module can hide fields while exposing operations:

```rust
mod delivery;

mod delivery {
    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub struct Delivery {
        id: u64,
        zone: u8,
        weight_kg: u16,
        distance_km: u32,
    }

    #[derive(Debug, Clone, Copy, PartialEq, Eq)]
    pub enum DeliveryError {
        UnknownZone(u8),
        WeightTooLarge(u16),
    }

    impl Delivery {
        pub fn new(
            id: u64,
            zone: u8,
            weight_kg: u16,
            distance_km: u32,
        ) -> Result<Self, DeliveryError> {
            if !(1..=3).contains(&zone) {
                return Err(DeliveryError::UnknownZone(zone));
            }
            if weight_kg > 100 {
                return Err(DeliveryError::WeightTooLarge(weight_kg));
            }

            Ok(Self { id, zone, weight_kg, distance_km })
        }

        pub fn id(&self) -> u64 { self.id }
        pub fn zone(&self) -> u8 { self.zone }
        pub fn weight_kg(&self) -> u16 { self.weight_kg }
        pub fn distance_km(&self) -> u32 { self.distance_km }
    }
}

fn main() {
    let delivery = delivery::Delivery::new(101, 1, 8, 4)
        .expect("valid delivery");

    println!("{}", delivery.id());
}

```

Private fields preserve the ability to change the representation. Getters are not always justified. If every field has a public getter and setter, the module has not hidden much. Here, the constructor is the valuable boundary because it establishes the validity rules.

A later chapter will discuss whether to accept already-validated domain values or primitive values at a public boundary. The decision should be based on trust. External data is untrusted until it is parsed and validated. Data inside the domain model can be represented by types that already embody invariants.

## How maintainability is measured in practice

Good design is rarely visible in a screenshot or benchmark. It becomes visible when requirements change:

- A new zone should require a finite, understandable set of changes.
- A new output format should not recalculate prices.
- A failed external request should not poison valid domain values.
- A test should be able to replace an expensive service with a deterministic implementation.
- A concurrent caller should not discover hidden mutable state.
- An invalid value should be rejected once, rather than defended against everywhere.

These qualities are not achieved by adding indirection until every function has a trait. They come from identifying which decisions belong together and predicting which decisions change independently.

A useful design review can be a set of questions:

1. **What is the component trying to ensure?**
2. **What assumptions does it make?**
3. **What external value crosses its boundary?**
4. **What result does it promise?**
5. **What can change independently?**
6. **What must change together?**
7. **What invalid state can the type system prevent?**

The answers may lead to a module, trait, enum, function, or pattern. The pattern is the final selection, not the first move.

## From problem to pattern

Design patterns catalog recurring arrangements that solve recurring design pressures. Each pattern gives names to roles and relationships. Strategy helps select interchangeable rules. Adapter helps reconcile incompatible interfaces. State makes valid transitions explicit. Observer distributes notification of change.

But a pattern is not a synonym for “good design.” An observer implementation is inappropriate if one component only needs a simple return value. A factory is unnecessary if the only construction decision is already represented in an enum variant. A singleton is often a disguised global dependency.

The following pressure test is useful before applying any pattern:

```text
1. Identify the unstable decision.
2. Name the responsibility that owns the decision.
3. Find the boundary across which the decision is used.
4. Express the smallest interface that serves that boundary.
5. Check whether Rust's ordinary functions, generics, modules, or enums already solve it.
6. Introduce a named pattern only if it clarifies repeated relationships.
```

This test prevents cargo-cult design. It also explains why patterns vary in idiomatic form. A design intent can have several implementations, and some intent is better expressed by an enum or closure in Rust than by a hierarchy of state objects.

## An initial design for the delivery system

We can now sketch a better architecture without making any premature pattern selection:

```mermaid
flowchart TD
    EXT[External data] --> PAR[Delivery parser]
    PAR --> DOM[Delivery domain values]
    DOM --> PR[Pricing service]
    PR --> INV[Invoice lines]
    INV --> TXT[Text renderer]
    INV --> JSON[JSON renderer]
```

The parser owns conversion and validation. Domain values preserve delivery invariants. The pricing service owns fee policy. Renderers own presentation. No renderer is required to know a fee formula, and no pricing implementation is required to format output.

A repository or database component can later supply deliveries. It can also be tested independently. If the delivery source changes from a database to an event stream, the domain and report layers do not necessarily change.

## Worked refactoring exercise: keeping risk local

Consider this code:

```rust
#[derive(Debug)]
struct Account {
    number: String,
    balance_cents: i64,
}

fn process(accounts: &mut [Account], number: &str, amount_cents: i64) {
    for account in accounts {
        if account.number == number {
            account.balance_cents += amount_cents;
            println!("{}", account.balance_cents);
            return;
        }
    }

    println!("account not found");
}
```

The function mixes lookup, mutation, validation, and output. It also conflates “missing account,” “invalid request,” and “accepted transaction” into print statements. A result type can make all three outcomes explicit:

```rust
#[derive(Debug)]
struct Account {
    number: String,
    balance_cents: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum AccountError {
    NotFound(String),
    InsufficientFunds {
        requested: i64,
        balance: i64,
    },
}

fn withdraw(
    accounts: &mut [Account],
    number: &str,
    amount_cents: i64,
) -> Result<i64, AccountError> {
    if amount_cents <= 0 {
        return Err(AccountError::InsufficientFunds {
            requested: amount_cents,
            balance: 0,
        });
    }

    let account = accounts
        .iter_mut()
        .find(|account| account.number == number)
        .ok_or_else(|| AccountError::NotFound(number.to_owned()))?;

    if account.balance_cents < amount_cents {
        return Err(AccountError::InsufficientFunds {
            requested: amount_cents,
            balance: account.balance_cents,
        });
    }

    account.balance_cents -= amount_cents;
    Ok(account.balance_cents)
}

fn main() {
    let mut accounts = vec![Account {
        number: "A-100".to_owned(),
        balance_cents: 5000,
    }];

    match withdraw(&mut accounts, "A-100", 1250) {
        Ok(balance) => println!("new balance: {balance}"),
        Err(error) => println!("withdrawal rejected: {error:?}"),
    }
}
```

The mutation remains in the lookup function. However, if the function is to serve a banking service, it might be better to preserve account lookup as a repository responsibility and transaction rules as a domain responsibility. That requires broader context. The immediate improvement is that output is no longer the protocol.

## Testing design, not just behavior

A test can show that a function produces the expected fee. It can also reveal whether design is too rigid by making the test setup difficult.

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn zone_one_delivery_has_base_and_distance_fee() {
        let delivery = Delivery {
            id: 1,
            zone: Zone::new(1).unwrap(),
            weight_kg: 8,
            distance_km: 4,
        };

        let result = StandardPricing.price(&delivery).unwrap();
        assert_eq!(result.value(), 300 + 4 * 50);
    }

    #[test]
    fn heavy_delivery_has_weight_surcharge() {
        let delivery = Delivery {
            id: 2,
            zone: Zone::new(2).unwrap(),
            weight_kg: 11,
            distance_km: 0,
        };

        let result = StandardPricing.price(&delivery).unwrap();
        assert_eq!(result.value(), 400 + 400);
    }
}
```

The tests demonstrate behavior, but they also depend on the same `Zone`, `Delivery`, and pricing types used by production code. They do not need a terminal or a network. This boundary makes a small unit test possible and fast.

When tests become painful, listen to the pain. It can indicate that the production code has hidden setup requirements, that a type combines unrelated policies, or that side effects are embedded in decisions.

## Common mistakes

**Mistake: treating one function with no private fields as bad design.**
A small function can be the correct boundary. Complexity should be introduced only when it controls a real cost.

**Mistake: making every policy trait-based.**
A trait is useful when behavior is substituted or hidden behind a boundary. A private `match` can be clearer than a public trait with one implementation.

**Mistake: separating code according to syntax.**
A report function and an image converter are both functions. They do not belong together. Cohesion is conceptual, not visual.

**Mistake: hiding mutable state rather than making ownership clear.**
A private `static mut` or hidden cache can remain a severe architecture problem. The module boundary is only useful if ownership and mutation rules are understandable.

**Mistake: optimizing for hypothetical reuse.**
The ability to change a zone should not force every project to use an elaborate plugin system.

**Mistake: confusing abstraction with indirection.**
A wrapper that exists only to forward calls usually adds code without hiding a meaningful decision.

## Exercises

### 1. Identify responsibilities

Read a function or module from a project you know. List every responsibility it performs. For each responsibility, write:

- the reason it might change;
- the data it reads;
- the side effects it performs;
- the callers that depend on it.

Do not refactor yet. Produce a responsibility map.

### 2. Split the delivery report

Extend the delivery example with:

- a text renderer;
- a JSON-style renderer represented as a `String`;
- a CSV-style renderer;
- a shared `InvoiceLine` model.

Refactor the report so each renderer has no zone or weight logic. Write tests that ensure all renderers contain the same precomputed amounts.

### 3. Replace panic with domain errors

Create a `ParseDelivery` operation that reads separate external values. It should reject invalid zone, negative weight, negative distance, and zero identifier. Define a single error type or a focused enum of parse errors. Do not use `panic` for user input.

### 4. Decide between abstraction and direct code

The company may have exactly two pricing policies: standard and promotional. Write two possible designs:

- a `match` over a `PricingMode` enum;
- a `trait` and two implementations.

Compare setup cost, test cost, future extension cost, and the risk of missing a pricing mode.

### 5. Find temporal coupling

Imagine an `ExportJob` that requires initialization, a renderer, and an output destination. Write one version that allows calls in the wrong order. Write one version that records each state with an enum. Identify the trade-off in each design.

### 6. Review a singleton

Find a singleton or global mutable variable in an existing program. Replace it in a small example with dependency passing. Explain what became easier and what became more verbose.

## Chapter summary

Software design is the arrangement of responsibilities, information, and change. Coupling describes a dependency; cohesion describes whether the parts of a component belong together. Encapsulation protects invariants, while abstraction hides unstable details behind meaningful boundaries.

The first step in a design change is not to select a pattern. It is to identify the unstable decision, the responsibility that owns it, and the boundary across which it is used. Rust provides modules, types, enums, traits, ownership, and functions that can express these boundaries naturally.

Design patterns become useful when a recurring problem and repeated relationships justify them. Before using a pattern, check whether ordinary functions, data types, or modules already provide the needed clarity.

## Further reading

- David L. Parnas, “On the Criteria To Be Used in Decomposing Systems into Modules.”
- John Ousterhout, *A Philosophy of Software Design*.
- Martin Fowler, *Refactoring: Improving the Design of Existing Code*.
- The Gang of Four, *Design Patterns: Elements of Reusable Object-Oriented Software*.
- The Rust API Guidelines, especially guidelines on types, traits, and error handling.

## What comes next

Chapter 2 develops the vocabulary of coupling and cohesion more precisely. It will introduce dependency direction, interfaces, and stable boundaries through a second concrete system rather than repeating the definitions as a checklist.
