# Chapter 1

# Software Design Is the Management of Change

## Learning objectives

By the end of this chapter, you should be able to:

- distinguish a program that works from a design that remains understandable as requirements change;
- identify the decisions and assumptions hidden inside ordinary code;
- reason about responsibilities and boundaries before choosing an architecture;
- understand why maintainability depends on how changes propagate through a system;
- use Rust's functions, modules, types, enums, traits, and ownership model to express design decisions;
- recognise when an abstraction is useful and when it introduces unnecessary complexity;
- explain the relationship between software design and design patterns.

---

## 1. A program works. Now what?

Imagine that a small bicycle delivery company wants a program to calculate delivery fees.

Every delivery has:

- an identifier;
- a destination zone;
- a package weight;
- a delivery distance.

The company has three zones, each with a different pricing rule. Heavy packages receive an additional handling fee.

A first implementation might look like this:

```rust
#[derive(Debug)]
struct Delivery {
    id: u64,
    zone: u8,
    weight_kg: u16,
    distance_km: u32,
}

fn print_report(deliveries: &[Delivery]) {
    let mut total_cents = 0_u64;

    for delivery in deliveries {
        let base_cents = match delivery.zone {
            1 => 300 + u64::from(delivery.distance_km) * 50,
            2 => 400 + u64::from(delivery.distance_km) * 45,
            3 => 500 + u64::from(delivery.distance_km) * 60,
            _ => panic!("unknown delivery zone"),
        };

        let handling_cents = if delivery.weight_kg > 10 {
            400
        } else {
            0
        };

        let fee_cents = base_cents + handling_cents;
        total_cents += fee_cents;

        println!(
            "Delivery {}: {} cents",
            delivery.id,
            fee_cents
        );
    }

    println!("Total: {total_cents} cents");
}

fn main() {
    let deliveries = vec![
        Delivery {
            id: 101,
            zone: 1,
            weight_kg: 8,
            distance_km: 4,
        },
        Delivery {
            id: 102,
            zone: 2,
            weight_kg: 12,
            distance_km: 7,
        },
    ];

    print_report(&deliveries);
}
```

There is nothing inherently wrong with this implementation for a small demonstration. It is readable, straightforward, and uses ordinary Rust constructs.

The important question is not whether this code is bad. The important question is what happens when the requirements change.

Suppose the company introduces the following requirements:

1. Zone 3 is divided into two smaller regions.
2. A fuel surcharge applies during certain periods.
3. Heavy packages have different handling fees in different cities.
4. The accounting department needs an invoice in another format.
5. The operations team needs a CSV export.
6. Some customers receive promotional pricing.
7. Tax must be included in invoices but excluded from an internal operational report.

The original function now has several reasons to change.

A modification to pricing might affect the reporting loop. A modification to output formatting might accidentally affect the calculation. Adding another export format might result in copying the same fee calculation into another function.

The code can remain syntactically valid while becoming increasingly difficult to modify safely.

This is where software design becomes important.

**Software design is the process of arranging responsibilities, data, and dependencies so that a system can evolve without every change becoming a system-wide problem.**

A program is not finished when it produces the correct output for today's requirements. It must also remain understandable when tomorrow's requirements arrive.

---

## 2. Requirements change; design determines the cost

Consider two different changes to the delivery system.

### Change A: a new output format

The company wants a CSV report.

If the fee calculation is mixed with printing, the programmer may have to duplicate or modify the calculation loop. There is now a risk that the terminal report and CSV report calculate different fees.

But the business rule has not changed. Only the representation of the result has changed.

### Change B: a new pricing policy

The company introduces promotional pricing.

This time, the calculation itself changes. The output format does not necessarily need to change.

These are independent sources of change:

| Change | What actually changes? |
|---|---|
| New CSV export | Presentation |
| New terminal layout | Presentation |
| New pricing region | Pricing policy |
| New handling fee | Pricing policy |
| New package validation rule | Domain model |
| New database provider | Data access |

A design becomes easier to maintain when changes can remain local to the decisions they affect.

This does not mean that every change must affect exactly one file or function. Real systems contain dependencies, and some changes legitimately cross multiple boundaries.

The goal is to avoid unnecessary propagation.

A useful question to ask when examining code is:

> If this requirement changes, how much unrelated code will I need to understand, modify, and retest?

The answer gives us an early indication of the design's quality.

### The cost of change

A change has more cost than the number of lines edited.

It can require:

- understanding existing assumptions;
- locating every place where a rule is duplicated;
- determining which components depend on the changed behavior;
- updating tests;
- checking that unrelated behavior remains correct;
- reviewing compatibility with other parts of the system.

A ten-line change can be risky if it affects a central component used everywhere. A hundred-line change can be relatively safe if it is isolated behind a well-defined boundary.

This is why maintainability cannot be measured by source-code length alone.

---

## 3. Find the decisions hidden inside the implementation

Return to the original `print_report` function.

It makes several decisions:

1. What does each zone mean?
2. How is the base delivery fee calculated?
3. What qualifies as a heavy package?
4. What is the handling surcharge?
5. How should an individual delivery be displayed?
6. How should the total be calculated?
7. Where should the result be written?

These decisions do not necessarily belong together.

For example, a pricing policy should not need to know whether the result will eventually be displayed in a terminal, written to a file, or sent to another service.

Likewise, a renderer should not need to know how the delivery fee was calculated.

We can begin by identifying responsibilities:

| Responsibility | Main concern |
|---|---|
| Delivery model | What information describes a delivery? |
| Validation | Is the supplied delivery data valid? |
| Pricing policy | How much should a delivery cost? |
| Invoice construction | Which calculated values belong in an invoice? |
| Rendering | How should invoice information be represented? |
| Output | Where should the rendered result go? |

This table does not tell us that we need six classes, six modules, or six traits.

It tells us that the system contains different decisions that deserve consideration.

A responsibility is best understood as a coherent reason for a component to change.

For instance:

- A delivery model may change when the domain's concept of a delivery changes.
- A pricing policy may change when commercial rules change.
- A renderer may change when an output format changes.

The implementation mechanism comes later.

---

## 4. A design boundary is not necessarily a class or trait

One common misunderstanding is that good design requires creating abstractions for every concept.

Rust provides several ways to establish boundaries:

- functions separate operations;
- modules separate implementation details;
- structs group related data;
- enums represent a fixed set of alternatives;
- traits describe behavior required by another component;
- ownership determines who controls a value;
- borrowing allows temporary access without transferring ownership.

A boundary can be as simple as a function accepting a value and returning a result.

For example:

```rust
fn calculate_fee(
    zone: u8,
    weight_kg: u16,
    distance_km: u32,
) -> u64 {
    let base = match zone {
        1 => 300 + u64::from(distance_km) * 50,
        2 => 400 + u64::from(distance_km) * 45,
        3 => 500 + u64::from(distance_km) * 60,
        _ => 0,
    };

    let handling = if weight_kg > 10 { 400 } else { 0 };

    base + handling
}
```

This function is already a boundary. Its caller does not need to know the formula.

However, it still has weaknesses:

- an invalid zone silently produces a zero base fee;
- the function accepts primitive values with no domain meaning;
- the pricing rules are fixed inside the function;
- the return type does not communicate the unit of the amount.

We can improve these properties without introducing a complicated architecture.

---

## 5. Use types to express domain meaning

Consider these values:

```rust
let weight = 12;
let distance = 12;
```

Both are integers, but they represent different things.

A function accepting two `u32` parameters cannot communicate their meanings through the types alone. A caller might accidentally reverse them.

A domain type gives a value a more precise meaning.

This is the idea behind a *newtype*: wrapping an existing type in a distinct type that represents a domain concept.

For the delivery system, we can represent the zones as an enum:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Zone {
    North,
    Central,
    South,
}
```

Unlike a raw integer, this enum cannot represent an arbitrary zone number.

External input still needs conversion and validation:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct InvalidZone(u8);

impl TryFrom<u8> for Zone {
    type Error = InvalidZone;

    fn try_from(value: u8) -> Result<Self, Self::Error> {
        match value {
            1 => Ok(Self::North),
            2 => Ok(Self::Central),
            3 => Ok(Self::South),
            other => Err(InvalidZone(other)),
        }
    }
}
```

Now invalid zone values are rejected when they enter the domain model.

The rest of the application can work with `Zone` rather than repeatedly checking whether an arbitrary integer is valid.

We can also give money a meaningful type:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct MoneyCents(u64);
```

This distinguishes an amount of money from an ordinary integer.

A value of `MoneyCents(500)` represents five currency units when the currency uses 100 minor units per major unit. It is not interchangeable with a distance or a count.

Notice that we have not created a trait, inheritance hierarchy, or elaborate object model. We have used types to make invalid assumptions harder to express.

Chapter 50 explores newtypes in greater depth. Here, the important principle is that a good domain model should communicate meaning rather than merely store primitive values.

---

## 6. Separate calculation from presentation

Let's introduce a small domain model.

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Delivery {
    id: u64,
    zone: Zone,
    weight_kg: u16,
    distance_km: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct MoneyCents(u64);

#[derive(Debug, Clone, PartialEq, Eq)]
struct InvoiceLine {
    delivery_id: u64,
    amount: MoneyCents,
}
```

An `InvoiceLine` represents a calculated result. It does not need to know how that result will be displayed.

We can define the pricing behavior:

```rust
trait PricingPolicy {
    fn calculate(&self, delivery: &Delivery) -> MoneyCents;
}
```

And provide one implementation:

```rust
struct StandardPricing;

impl PricingPolicy for StandardPricing {
    fn calculate(&self, delivery: &Delivery) -> MoneyCents {
        let base_cents = match delivery.zone {
            Zone::North => 300 + u64::from(delivery.distance_km) * 50,
            Zone::Central => 400 + u64::from(delivery.distance_km) * 45,
            Zone::South => 500 + u64::from(delivery.distance_km) * 60,
        };

        let handling_cents = if delivery.weight_kg > 10 {
            400
        } else {
            0
        };

        MoneyCents(base_cents + handling_cents)
    }
}
```

We can now calculate invoice lines:

```rust
fn create_invoice_lines(
    deliveries: &[Delivery],
    pricing: &impl PricingPolicy,
) -> Vec<InvoiceLine> {
    deliveries
        .iter()
        .map(|delivery| InvoiceLine {
            delivery_id: delivery.id,
            amount: pricing.calculate(delivery),
        })
        .collect()
}
```

The function accepts any type that implements `PricingPolicy`.

It does not know whether the pricing implementation uses a fixed formula, promotional rules, or a customer-specific policy. It only knows the behavior it requires: calculate a delivery's price.

The renderer can remain independent:

```rust
fn render_text_invoice(lines: &[InvoiceLine]) -> String {
    let mut output = String::from("Delivery invoice\n");

    for line in lines {
        let cents = line.amount.0;
        let whole = cents / 100;
        let fraction = cents % 100;

        output.push_str(&format!(
            "Delivery {}: {}.{:02}\n",
            line.delivery_id,
            whole,
            fraction
        ));
    }

    output
}
```

The renderer receives calculated invoice lines. It does not know about zones, package weights, or pricing formulas.

It also formats money using integer arithmetic. Converting integer cents to `f64` just to display two decimal places is unnecessary and can introduce avoidable floating-point representation concerns.

### What has changed?

The original function performed calculation and presentation in one place.

The revised design has a clearer flow:

```mermaid
flowchart TD
    A[Delivery data] --> B[Validated Delivery values]
    B --> C[Pricing policy]
    C --> D[Invoice lines]
    D --> E[Text renderer]
    D --> F[Other renderer]
    E --> G[Output]
    F --> G
```

This is not a complete production architecture. It is a small demonstration of a design boundary.

The important result is that presentation can change without rewriting pricing, and pricing can change without rewriting presentation.

### Why use a trait here?

A trait is useful when a component needs behavior without needing to know the concrete implementation.

But a trait has a cost:

- another abstraction to understand;
- another type to implement;
- another boundary to maintain;
- potentially more complicated code navigation.

If the application will always have exactly one pricing formula and there is no meaningful need to substitute it, a normal function may be simpler.

The trait becomes more useful when the system genuinely supports multiple policies, when tests need controlled implementations, or when the pricing implementation belongs behind an architectural boundary.

**The purpose of an abstraction is not to make code look abstract. Its purpose is to hide a decision that should not concern the caller.**

---

## 7. The difference between a design decision and an implementation mechanism

It is useful to distinguish three things:

1. **The problem:** what needs to be solved?
2. **The design decision:** which responsibilities and relationships should exist?
3. **The implementation mechanism:** which language features express that design?

For example:

| Level | Delivery system example |
|---|---|
| Problem | The system must support different pricing policies |
| Design decision | Pricing should be independent of invoice rendering |
| Implementation mechanism | A function, enum, generic parameter, or trait |

The same design decision can be implemented in multiple ways.

### Option A: an enum

If the application has a small, known set of pricing modes, an enum may be sufficient:

```rust
enum PricingMode {
    Standard,
    Promotional,
}
```

A function can match on the selected mode.

This is simple and makes the alternatives explicit. Adding a new variant requires updating the places that match on it, which can be desirable because the compiler helps locate affected code.

### Option B: generics and traits

If pricing policies are separate implementations selected by the application, a generic function can accept any implementation of `PricingPolicy`.

This uses static dispatch: the compiler knows the concrete type at compile time and can generate code for that implementation.

### Option C: trait objects

If the application needs to choose an implementation dynamically at runtime, it can use a trait object such as:

```rust
Box<dyn PricingPolicy>
```

This uses dynamic dispatch. The concrete implementation is selected at runtime through a trait-object interface.

These choices are not interchangeable in every situation.

| Approach | Useful when | Main trade-off |
|---|---|---|
| Enum | Alternatives are known and finite | Adding a variant can require updating matches |
| Generic trait parameter | The implementation is selected by the caller or at compile time | Concrete types participate in the function's type |
| Trait object | Implementations need to be stored or selected dynamically | Dynamic dispatch and object-safety constraints |

We will study these mechanisms in more detail in later chapters.

For now, remember that the design decision comes first. The language feature is selected to express it.

---

## 8. Encapsulation: protect what must remain true

An invariant is a condition that must remain true for an object or system to be valid.

For a delivery, possible invariants include:

- the identifier must not be zero;
- the zone must be recognised;
- the weight must not exceed the company's supported limit;
- the distance must be non-negative.

Rust's type system can help enforce these rules.

Consider a delivery type with private fields:

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Delivery {
    id: u64,
    zone: Zone,
    weight_kg: u16,
    distance_km: u32,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum DeliveryError {
    InvalidId,
    WeightTooLarge,
}
```

A constructor can validate incoming values:

```rust
impl Delivery {
    fn new(
        id: u64,
        zone: Zone,
        weight_kg: u16,
        distance_km: u32,
    ) -> Result<Self, DeliveryError> {
        if id == 0 {
            return Err(DeliveryError::InvalidId);
        }

        if weight_kg > 100 {
            return Err(DeliveryError::WeightTooLarge);
        }

        Ok(Self {
            id,
            zone,
            weight_kg,
            distance_km,
        })
    }
}
```

The fields are private to the module. External code must use the constructor rather than directly creating a `Delivery`.

Once a `Delivery` has been constructed successfully, the rest of the domain can rely on the constructor's validation rules, provided the module does not expose another way to violate them.

This is the practical value of encapsulation: the component controls how its valid state is created and maintained.

### Encapsulation is not the same as hiding every field

Private fields alone do not automatically produce a good design.

A type that exposes a public setter for every field may still allow callers to create invalid combinations. A module that hides every detail but exposes dozens of trivial forwarding methods may be harder to use than a simpler public structure.

The question is not whether a field is private.

The question is:

> Which rules must this type protect, and which operations should callers be allowed to perform?

For simple data-transfer structures, public fields may be perfectly reasonable. For domain objects with important invariants, controlled construction and mutation may be worth the additional structure.

### External data is not automatically trustworthy

An important distinction exists between values received from outside the program and values already validated by the domain.

A value read from a file, database, network request, or user input should be treated as untrusted until it has been parsed and validated.

Using `panic!` for invalid external data is usually inappropriate. A malformed request is an expected failure mode, not necessarily a programming bug.

Use `Result` to communicate recoverable errors.

Panics are more appropriate for situations where the program has violated an assumption that should have been guaranteed internally, or where continuing would be unsafe or meaningless.

---

## 9. Good design does not eliminate coupling

Every useful component depends on something.

A renderer depends on the structure of the data it renders. A pricing policy depends on the delivery information it needs. A database adapter depends on a database interface.

Zero coupling is not a realistic objective.

The useful objective is to make dependencies intentional and appropriate.

Imagine that a pricing function directly accesses a database, sends an email, and writes a terminal report. It now knows about several unrelated systems.

If the database schema changes, the pricing function may need modification. If the email provider changes, the pricing function may need modification. If the report format changes, the pricing function may need modification.

Those dependencies are unnecessary if the pricing function only needs a delivery and a pricing policy.

A useful design question is:

> Does this component need to know this detail to fulfil its responsibility?

If the answer is no, the dependency may be unnecessary.

This is the beginning of information hiding and dependency management. Chapter 2 examines coupling, cohesion, and separation of concerns more directly.

---

## 10. Change should be visible at the right boundary

A well-designed system does not necessarily hide every change. It makes the consequences of change understandable.

Consider adding a new zone.

With the enum-based model, adding a zone requires extending the `Zone` enum and updating the pricing policy's exhaustive match. The compiler can help locate the affected logic.

That is a useful form of coupling: the pricing policy must know how to price every supported zone.

Now consider adding a new output format.

The pricing policy should not need to change. The new renderer should consume the existing invoice-line model.

That separation is useful because the two decisions evolve independently.

This illustrates an important distinction:

- **Necessary coupling:** a component depends on information required to do its job.
- **Accidental coupling:** a component depends on details that are unrelated to its responsibility.

Good design does not try to remove all dependencies. It tries to remove accidental ones while preserving the necessary relationships.

---

## 11. Design patterns are responses to recurring design pressures

A design pattern is a named, reusable arrangement of responsibilities and relationships that addresses a recurring software design problem.

Patterns are useful because they give engineers a shared vocabulary.

For example:

- **Strategy** describes interchangeable algorithms behind a common interface.
- **Adapter** reconciles interfaces that do not naturally fit together.
- **Observer** allows interested components to be notified about changes.
- **State** represents behavior that depends on an object's current state.
- **Builder** separates the construction of a complex value from its final representation.

But a pattern is not automatically an improvement.

Suppose the delivery system has only one pricing formula and no expectation of additional policies. Introducing a trait hierarchy, factory, registry, and plugin mechanism may make the program harder to understand.

A simple function could be enough.

A pattern is useful when the problem and its design pressures justify the additional structure.

### A pattern-selection process

Before choosing a pattern, work through these questions:

1. What is the actual problem?
2. Which requirement or decision is likely to change?
3. Which component should own that decision?
4. Which other components need to use it?
5. What is the smallest useful boundary between them?
6. Can ordinary functions, enums, modules, or generics already express the design?
7. Would a named pattern make the relationships clearer?
8. What additional complexity would the pattern introduce?

This process prevents pattern-driven design, where an engineer begins with a pattern and searches for a problem to justify it.

The better approach is problem-first design: understand the pressure, then choose an appropriate solution.

---

## 12. A practical design review

When examining a component, use the following questions.

### Responsibility

- What is this component responsible for?
- What are its reasons to change?
- Does it combine decisions that evolve independently?

### Dependencies

- What does it need to know?
- Does it depend on concrete implementation details unnecessarily?
- Are its dependencies explicit?

### Data and invariants

- What values can it receive?
- Which values are valid?
- Where should validation happen?
- Can the type system prevent invalid states?

### Behavior

- Does the component perform side effects?
- Are those side effects necessary for its responsibility?
- Does the caller need to know about hidden ordering requirements?

### Evolution

- What happens when a requirement changes?
- Which components must change together?
- Can the change be tested without starting unrelated infrastructure?

These questions are more useful than asking whether the code uses enough traits, modules, or patterns.

A design review is not a search for a particular architecture. It is an examination of whether the current structure matches the actual problem.

---

## 13. Common design mistakes

### Mistake 1: assuming that working code is necessarily well-designed

A program can produce correct output while mixing unrelated decisions. Correctness for today's input does not guarantee that future changes will be safe.

### Mistake 2: creating abstractions before identifying a problem

A trait with one implementation is not automatically useful. A module for every small function is not automatically maintainable.

Introduce boundaries when they clarify responsibility, protect invariants, or reduce unnecessary dependencies.

### Mistake 3: confusing fewer lines with simpler design

A compact function that performs validation, database access, pricing, and rendering may be harder to maintain than several focused functions.

Conversely, splitting every operation into a separate abstraction can make a small program unnecessarily complicated.

### Mistake 4: using primitive values for every domain concept

An integer may represent a user ID, a price, a distance, or a quantity. Those values are not interchangeable merely because they share a machine representation.

Use domain types when they prevent meaningful mistakes or communicate important invariants.

### Mistake 5: treating every error as a panic

Invalid user input, missing records, and failed network requests are expected operational outcomes. They should normally be represented through explicit error handling.

### Mistake 6: translating object-oriented patterns mechanically into Rust

Rust has different tools and constraints. Enums, traits, generics, ownership, and composition can express design intent without reproducing class hierarchies.

The goal is to preserve the useful design idea, not to reproduce another language's structure.

### Mistake 7: designing for hypothetical requirements

A system should be capable of evolving, but speculative flexibility has a cost. Do not build a plugin architecture merely because a plugin architecture might be useful someday.

Design around known requirements and credible sources of change.

---

## 14. Exercises

These exercises are intended to develop design judgement. Some have multiple valid solutions. Explain your reasoning rather than searching for one prescribed architecture.

### Exercise 1 — Find the hidden decisions

Choose a function from a project you have written.

Identify:

- the data it receives;
- the decisions it makes;
- the side effects it performs;
- the assumptions it relies on;
- the reasons it might need to change.

Do not refactor it immediately. First write down what the function is actually responsible for.

### Exercise 2 — Extend the delivery system

The delivery company introduces a CSV report.

Design the change so that:

- pricing is calculated only once;
- the text and CSV renderers consume the same invoice-line data;
- neither renderer contains zone or weight rules.

Explain which parts of the system need to change and which should remain untouched.

### Exercise 3 — Represent invalid states

The original delivery model stores a zone as a `u8`.

Design a representation that allows only the three supported zones.

Then explain:

- how external input becomes a valid zone;
- what happens when the input is invalid;
- why the rest of the application should not need to repeat the same validation.

### Exercise 4 — Choose the right mechanism

The company now supports standard and promotional pricing.

Compare three designs:

1. an enum and a `match`;
2. a generic function using a pricing trait;
3. a trait object selected at runtime.

For each design, discuss:

- how a new policy is added;
- how the implementation is selected;
- how easy it is to test;
- what complexity it introduces.

Do not assume that the most flexible option is automatically the best one.

### Exercise 5 — Identify unnecessary dependencies

Imagine that a pricing function:

- reads deliveries from a database;
- calculates fees;
- sends email notifications;
- writes a terminal report.

Identify which operations are necessary to calculate a fee.

Propose boundaries that allow pricing to be tested without a database, email provider, or terminal.

### Exercise 6 — Find an invariant

Choose a domain type from a project you know.

Identify at least one condition that must always be true for a value of that type to be valid.

Explain where the condition should be enforced and whether Rust's type system can help preserve it.

### Exercise 7 — Pattern or ordinary code?

For each situation, decide whether a named design pattern is justified:

- A function has one fixed calculation.
- A system supports several interchangeable payment providers.
- A parser converts one external format into an internal type.
- A component must notify several subscribers when data changes.
- A small enum determines which of two fixed operations should run.

Explain why you selected a pattern or chose ordinary Rust constructs instead.

---

## 15. Chapter summary

Software design is fundamentally about managing change.

A program can work correctly while still being difficult to extend, test, or maintain. The problem often lies in how responsibilities and dependencies are arranged rather than in the syntax of the implementation.

The central ideas introduced in this chapter are:

- **Responsibility:** a coherent reason for a component to change.
- **Abstraction:** exposing the behavior a caller needs while hiding irrelevant implementation decisions.
- **Encapsulation:** controlling access to state and protecting invariants.
- **Domain modelling:** using types to express the meaning and validity of data.
- **Separation of decisions:** keeping independently changing concerns from becoming unnecessarily dependent.
- **Design patterns:** reusable arrangements that address recurring design pressures, not mandatory structures to insert into every program.

Rust gives us several tools for expressing these ideas: functions, modules, structs, enums, traits, generics, and ownership.

None of these tools guarantees good design by itself. Their value depends on whether they express the actual responsibilities and constraints of the problem.

The most important habit to develop is this:

**Before deciding how to structure the code, understand what is likely to change, why it will change, and which part of the system should be responsible for that change.**

## Further reading

1. David L. Parnas, [“On the Criteria To Be Used in Decomposing Systems into Modules”](https://doi.org/10.1145/361598.361623), *Communications of the ACM*, 1972. A foundational paper on information hiding and modular decomposition.
2. John Ousterhout, *A Philosophy of Software Design*. A discussion of complexity, deep modules, and the cost of managing dependencies.
3. Martin Fowler, *Refactoring: Improving the Design of Existing Code*. A practical treatment of improving internal structure while preserving observable behavior.
4. Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides, *Design Patterns: Elements of Reusable Object-Oriented Software*. The classic catalogue of object-oriented design patterns.
5. [The Rust Programming Language](https://doc.rust-lang.org/book/). The official introductory book covering ownership, types, modules, traits, and error handling.
6. [The Rust API Guidelines](https://rust-lang.github.io/api-guidelines/). Recommendations for designing consistent and usable Rust APIs.

## What comes next

Chapter 2 examines coupling, cohesion, and separation of concerns in greater detail.

This chapter introduced the idea that design determines how changes propagate. The next chapter develops a more precise vocabulary for analysing those dependencies, deciding which components belong together, and identifying boundaries that make a system easier to evolve.