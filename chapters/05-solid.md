# Chapter 5

# SOLID: Responsibilities, Substitution, and Contracts

## Learning objectives

- apply the five SOLID principles to concrete Rust designs;
- recognize when responsibilities are mixed;
- write substitutable implementations with traits;
- design interfaces that clients actually need;
- avoid converting principles into blanket rules.

## SOLID is a vocabulary for design pressure

SOLID names five pressures that recur in object-oriented systems. They remain useful in Rust when they are interpreted as responsibilities and contracts rather than as requirements for classes.

| Principle | Engineering question |
|---|---|
| Single responsibility | Does this component have one coherent reason to change? |
| Open/closed | Can behavior extend without reopening stable code? |
| Liskov substitution | Can a substitute honor every caller's expectations? |
| Interface segregation | Do clients depend only on capabilities they use? |
| Dependency inversion | Do policies depend on abstractions rather than volatile details? |

## Single responsibility

A report function that downloads, parses, calculates, and writes is difficult to test and change. Split the decisions according to ownership:

```rust
trait RecordSource {
    fn records(&self) -> Vec<String>;
}

trait RecordParser {
    fn parse(&self, records: &[String]) -> Result<Vec<u64>, &'static str>;
}

trait SummaryWriter {
    fn write(&self, summary: u64);
}

fn generate_summary<S: RecordSource, P: RecordParser, W: SummaryWriter>(
    source: &S,
    parser: &P,
    writer: &W,
) -> Result<(), &'static str> {
    let records = source.records();
    let numbers = parser.parse(&records)?;
    let summary = numbers.iter().sum();
    writer.write(summary);
    Ok(())
}
```

The orchestration function has a clear responsibility: coordinate three stages. Each stage has its own reason to change.

## Open/closed

Open/closed means adding behavior without repeatedly modifying stable decision code. An enum is excellent when variants are finite and every caller must handle all variants:

```rust
enum TaxRegion {
    Domestic,
    Export,
}

fn tax(region: TaxRegion, amount_cents: u64) -> u64 {
    match region {
        TaxRegion::Domestic => amount_cents * 8 / 100,
        TaxRegion::Export => 0,
    }
}
```

But adding a tax region requires revising every match. A trait is useful when implementations are independently developed:

```rust
trait TaxPolicy {
    fn tax(&self, amount_cents: u64) -> u64;
}

struct DomesticTax;
impl TaxPolicy for DomesticTax {
    fn tax(&self, amount_cents: u64) -> u64 { amount_cents * 8 / 100 }
}

fn calculate<T: TaxPolicy>(policy: &T, amount_cents: u64) -> u64 {
    policy.tax(amount_cents)
}
```

No system is closed to every change. Choose the axis of extension from likely requirements.

## Liskov substitution

Substitutability means an implementation honors the behavioral contract accepted by callers. A cache implementation that silently drops every value cannot substitute for a required cache despite satisfying a trait signature.

```rust
trait ItemStore {
    fn put(&mut self, key: String, value: String);
    fn get(&self, key: &str) -> Option<&str>;
}

struct MemoryStore {
    values: std::collections::HashMap<String, String>,
}

impl ItemStore for MemoryStore {
    fn put(&mut self, key: String, value: String) {
        self.values.insert(key, value);
    }

    fn get(&self, key: &str) -> Option<&str> {
        self.values.get(key).map(String::as_str)
    }
}
```

The contract should state whether `put` is durable, whether it can evict values, whether `get` can return a stale value, and whether a key is guaranteed. Function signatures alone cannot document every behavioral promise.

## Interface segregation

A large trait burdens implementations:

```rust
trait AdministrativeService {
    fn create_user(&mut self, name: &str);
    fn delete_user(&mut self, id: u64);
    fn export_audit_log(&self) -> String;
}
```

An audit exporter may need no mutation methods. Prefer focused traits:

```rust
trait UserAdmin {
    fn create_user(&mut self, name: &str);
    fn delete_user(&mut self, id: u64);
}

trait AuditExport {
    fn export_audit_log(&self) -> String;
}
```

The separated traits are not always separate implementations. A type can implement several focused capabilities.

## Dependency inversion

High-level billing policy should not depend directly on a PostgreSQL type:

```rust
trait InvoiceRepository {
    fn save(&mut self, invoice_id: u64, total_cents: u64) -> Result<(), &'static str>;
}

struct InvoiceService<R> {
    repository: R,
}

impl<R: InvoiceRepository> InvoiceService<R> {
    fn finalize_invoice(&mut self, invoice_id: u64, total_cents: u64) -> Result<(), &'static str> {
        if total_cents == 0 { return Err("invoice is empty"); }
        self.repository.save(invoice_id, total_cents)
    }
}
```

The service owns the policy and names the persistence capability it needs. The concrete repository is constructed at a composition boundary.

## The principles interact

Dependency inversion makes interface segregation practical. A focused interface makes substitution meaningful. Single responsibility reduces the number of behaviors an implementation must honor. Open/closed provides extension at stable decisions.

## Common mistakes

- Implementing SOLID as a class-counting exercise.
- Creating a trait for every struct.
- Adding interfaces that expose implementation details.
- Treating substitutability as identical performance or return value.
- Ignoring Rust ownership and dynamic dispatch when interpreting a principle.

## Exercises

1. Split a service that logs, validates, persists, and notifies.
2. Build a tax policy as an enum and as a trait; compare extension risks.
3. Write a `Logger` trait with one method and evaluate where interface segregation adds value.
4. Add two implementations of `InvoiceRepository` and test the invoice service against both.
5. Document behavioral guarantees that cannot be shown only in a trait signature.

## Chapter summary

SOLID identifies recurring design pressures. It does not prescribe one exact Rust structure. Responsibilities guide module boundaries, contracts guide traits and generics, and stable abstractions guide dependency direction. Principles become useful when they help explain change, substitution, or responsibility.
