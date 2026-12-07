# Chapter 7

# Principles into Patterns: When Structure Becomes a Solution

## Learning objectives

- distinguish a principle, idiom, and design pattern;
- recognize when a pattern adds clarity rather than ceremony;
- evaluate patterns against change, invariants, and ownership;
- establish a repeated method for studying later patterns;
- explain the role of names in a shared engineering vocabulary.

## The relationship is not a hierarchy

A principle is a broad engineering guideline. A pattern is a known arrangement of responsibilities that addresses a recurring problem. An idiom is a language-specific expression.

For example, encapsulation is a principle. A private field with a constructor is an idiom or mechanism. A state machine is a pattern or architecture if it gives named structure to transitions. A builder API is a pattern in one context and a compile-time-safe Rust API in another.

## Reading a design pressure

Every pattern discussion in this book will start with a system that becomes difficult to maintain:

1. identify an unstable decision;
2. locate the responsibility that owns it;
3. identify the boundary across which the decision crosses;
4. try the simplest ordinary mechanism;
5. add structure if repeated relationships justify it;
6. name the pattern only after understanding the problem.

Consider interchangeable payment algorithms:

```rust
trait PaymentProcessor {
    fn charge(&self, amount_cents: u64) -> Result<(), &'static str>;
}

struct CardProcessor;
impl PaymentProcessor for CardProcessor {
    fn charge(&self, amount_cents: u64) -> Result<(), &'static str> {
        if amount_cents == 0 { Err("zero charge") } else { Ok(()) }
    }
}

struct InvoiceProcessor;
impl InvoiceProcessor {
    fn charge(&self, amount_cents: u64) -> Result<(), &'static str> {
        if amount_cents == 0 { Err("zero charge") } else { Ok(()) }
    }
}
```

If the system only has one processor and no likely alternative, trait indirection is unnecessary. If card, invoice, and wallet implementations share a single call boundary, Strategy becomes a useful name for the arrangement.

## Name as communication

A pattern name is valuable when it lets engineers communicate an entire responsibility relationship. Saying “this is an adapter” communicates intent only if the adapter genuinely reconciles interfaces. Saying “it is a singleton” communicates little unless global lifetime and shared state are intentional and understood.

A name is also a warning. The Observer name implies subscriptions and event distribution. The Visitor name implies operations external to a closed set of data variants. Applying the name when those relationships do not exist creates misleading documentation.

## A pattern selection matrix

| Question | Result |
|---|---|
| Does the problem require substitution? | Strategy, factory, bridge, or dependency injection |
| Must invalid operations be prevented? | Type-state, enum, or state pattern |
| Are multiple handlers involved? | Chain or middleware |
| Is object structure recursive? | Composite |
| Must operations vary across closed variants? | Visitor or enum methods |
| Is construction complex or invalid? | Builder or type-state builder |

This matrix is a prompt, not an answer. One project can satisfy several rows for different reasons.

## A worked decision: export formats

An application exports reports as text and JSON. An enum could represent each format:

```rust
enum ExportFormat {
    Text,
    Json,
}

fn export(format: ExportFormat, rows: &[String]) -> String {
    match format {
        ExportFormat::Text => rows.join("\n"),
        ExportFormat::Json => format!("[{}]", rows.iter()
            .map(|row| format!("\"{row}\""))
            .collect::<Vec<_>>().join(",")),
    }
}
```

If `ExportFormat` never grows and callers are internal, a match is the simplest design. If third-party formats can be registered at runtime, a trait and registry become appropriate. The pattern is selected by extensibility, not the number of implementations.

## Complexity budget

Every pattern spends a complexity budget:

- extra types;
- indirection;
- lifetime and ownership decisions;
- testing composition;
- new terms for maintainers;
- more places to change for a cross-cutting operation.

Spend it only when the benefit exceeds the cost. In a small binary, direct enum matching can be more maintainable than a plugin framework.

## How this book studies a pattern

Each major pattern chapter begins with a realistic breakage, develops the need, then studies:

- responsibilities and relationships;
- the traditional object-oriented idea when useful;
- the idiomatic Rust implementation;
- ownership and lifetime implications;
- alternatives;
- trade-offs;
- tests and exercises.

Some chapters will conclude that a pattern is not idiomatic or unnecessary in Rust.

## Common mistakes

- Starting with a pattern name and searching for a use.
- Treating every repeated operation as strategy.
- Using Java-shaped hierarchy language for every Rust abstraction.
- Ignoring whether the type set is open or closed.
- Naming an ordinary function “service” and assuming complexity vanished.

## Exercises

1. For an existing project, identify one principle violated in a concrete example.
2. Name a recurring responsibility that could become a pattern, but explain why it might not need one.
3. Compare enum matching and trait implementations for temperature units.
4. Create a pattern-selection argument for a small team that will maintain a weekly report generator.
5. Identify one abstraction in an external library and explain whether it is a principle, idiom, or pattern.

## Chapter summary

Principles explain why a design helps. Idioms express mechanisms in a language. Patterns name recurring arrangements with roles and relationships. Pattern selection is an engineering judgment based on change, type stability, ownership, and complexity. The next part examines creational patterns while asking whether constructors, enums, builders, and clones already provide simpler Rust mechanisms.
