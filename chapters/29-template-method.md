# Chapter 29

# Template Method: Defining a Sequence of Steps

## Learning objectives
- separate an invariant workflow from variable steps;
- implement template workflows with traits and generic functions;
- avoid default methods that hide complex rules;
- use dependency callbacks and closures as alternatives;
- test hooks independently.

## The import workflow

CSV and JSON import share parse, validate, store, and report steps. The parse and report implementations vary.

```rust
trait Importer {
    fn parse(&self, input: &str) -> Result<Vec<u64>, &'static str>;
    fn report(&self, count: usize);

    fn import(&self, input: &str) -> Result<(), &'static str> {
        let rows = self.parse(input)?;
        if rows.is_empty() { return Err("no rows"); }
        self.report(rows.len());
        Ok(())
    }
}

struct CsvImporter;
impl Importer for CsvImporter {
    fn parse(&self, input: &str) -> Result<Vec<u64>, &'static str> { input.split(',').map(|value| value.parse().map_err(|_| "invalid CSV")).collect() }
    fn report(&self, count: usize) { println!("imported {count} CSV rows"); }
}

fn main() { CsvImporter.import("1,2,3").unwrap(); }
```

The `import` method is a template: the workflow is stable and hooks vary.

## Generic workflow function

```rust
fn import_workflow<P, R>(input: &str, parse: P, report: R) -> Result<(), &'static str>
where P: Fn(&str) -> Result<Vec<u64>, &'static str>, R: Fn(usize),
{
    let rows = parse(input)?;
    if rows.is_empty() { return Err("no rows"); }
    report(rows.len());
    Ok(())
}

fn main() { import_workflow("1,2", |input| input.split(',').map(|v| v.parse().map_err(|_| "bad")).collect(), |n| println!("{n}")).unwrap(); }
```

A generic function is often simpler when hooks are independent operations.

## Trade-offs

- Default trait methods share workflow and hooks.
- Closures allow one-use workflows.
- Inheritance-like default methods can hide orchestration.
- Hooks should return errors for meaningful failure.

## Exercises
1. Add validation and persistence hooks.
2. Compare trait and closure implementations.
3. Test invalid parse behavior.
4. Explain one fragile default-method risk.
5. Document hook ordering.

## Chapter summary

Template Method defines a stable sequence and delegates variable steps. Rust trait default methods and generic workflow functions implement the intent without inheritance. Use the smallest representation that makes step order visible.
