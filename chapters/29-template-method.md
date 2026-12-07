
# Chapter 29

# Template Method: Defining a Sequence of Steps

## Learning objectives

By the end of this chapter, you should be able to:

- separate an invariant workflow from its variable steps;
- explain the Template Method pattern and its relationship to the Hollywood Principle;
- implement template workflows using Rust traits and default methods;
- implement the same idea using generic functions and closures;
- understand how hook ordering, errors, and side effects affect workflow design;
- decide when a trait-based template is useful and when an ordinary function is simpler;
- test individual hooks and the complete workflow independently.

## 1. The problem: similar workflows, different steps

Imagine an application that imports data from different file formats.

It supports CSV and JSON files. Although their formats differ, the application must perform essentially the same sequence of operations:

1. Parse the input.
2. Validate the parsed records.
3. Store the valid records.
4. Report the result.

The parsing rules differ between CSV and JSON. Their reporting requirements might differ too. However, the overall order of operations should remain consistent.

Without a shared workflow, each importer might implement the entire sequence independently:

```rust
struct CsvImporter;

impl CsvImporter {
    fn import(&self, input: &str) -> Result<(), &'static str> {
        let rows = self.parse(input)?;

        if rows.is_empty() {
            return Err("no rows");
        }

        self.store(&rows)?;
        println!("imported {} CSV rows", rows.len());

        Ok(())
    }

    fn parse(&self, input: &str) -> Result<Vec<u64>, &'static str> {
        input
            .split(',')
            .map(|value| {
                value.parse().map_err(|_| "invalid CSV")
            })
            .collect()
    }

    fn store(&self, rows: &[u64]) -> Result<(), &'static str> {
        println!("storing {} CSV records", rows.len());
        Ok(())
    }
}
```

A JSON importer would need its own `import` method, even if the overall sequence remained identical.

This creates duplication. If the application later introduces a new validation rule or changes the order of operations, every importer must be updated consistently.

The underlying problem is not that parsing needs different implementations. That variation is expected.

The problem is that the application has no single place defining the shared workflow.

We want two things:

- The overall sequence should be controlled centrally.
- Individual steps should remain customizable.

This is the design pressure addressed by Template Method.

## 2. Understanding Template Method

**Template Method is a behavioral design pattern that defines the skeleton of an algorithm while allowing selected steps to be implemented or customized independently.**

The important idea is that the algorithm's structure remains stable, even when some of its individual operations vary.

Consider the import workflow:

```text
             Import
                |
                v
              Parse
                |
                v
             Validate
                |
                v
              Store
                |
                v
              Report
```

The sequence belongs to the shared workflow. The individual implementations belong to the specific importer.

A CSV importer might parse comma-separated values, while a JSON importer might deserialize structured objects. Both still follow the same overall process.

The template method is the operation that controls this sequence. The customizable operations are commonly called **hooks** or primitive operations.

A hook is an operation that the shared workflow invokes but does not fully implement itself.

### The Hollywood Principle

Template Method is closely related to the Hollywood Principle:

> Don't call us, we'll call you.

The idea is that the shared workflow controls when its customizable operations execute.

An importer does not independently decide when validation or storage should happen. The workflow invokes those operations at the appropriate points.

This reverses the direction of control:

- The workflow decides the sequence.
- Implementations supply the varying behavior.
- The workflow invokes those implementations.

This is different from simply collecting several helper functions and allowing every caller to invoke them in whatever order it wants.

## 3. Implementing Template Method with Rust traits

Rust does not use class inheritance to implement this pattern. A trait can provide a default method that defines the shared workflow, while requiring implementors to provide the operations that vary.

Consider the importer interface:

```rust
trait Importer {
    fn parse(&self, input: &str) -> Result<Vec<u64>, &'static str>;

    fn validate(&self, rows: &[u64]) -> Result<(), &'static str>;

    fn store(&self, rows: &[u64]) -> Result<(), &'static str>;

    fn report(&self, count: usize);

    fn import(&self, input: &str) -> Result<(), &'static str> {
        let rows = self.parse(input)?;

        self.validate(&rows)?;

        self.store(&rows)?;

        self.report(rows.len());

        Ok(())
    }
}
```

The `import` method is the template method.

It defines the sequence:

1. `parse`
2. `validate`
3. `store`
4. `report`

The trait requires each importer to implement the individual operations. However, the default `import` implementation is shared.

Now implement the trait for a CSV importer:

```rust
struct CsvImporter;

impl Importer for CsvImporter {
    fn parse(&self, input: &str) -> Result<Vec<u64>, &'static str> {
        input
            .split(',')
            .map(|value| {
                value.parse().map_err(|_| "invalid CSV")
            })
            .collect()
    }

    fn validate(&self, rows: &[u64]) -> Result<(), &'static str> {
        if rows.is_empty() {
            return Err("no rows");
        }

        Ok(())
    }

    fn store(&self, rows: &[u64]) -> Result<(), &'static str> {
        println!("storing {} CSV records", rows.len());
        Ok(())
    }

    fn report(&self, count: usize) {
        println!("imported {count} CSV rows");
    }
}
```

A JSON importer can implement the same interface with different parsing and reporting behavior.

The shared workflow does not need to know how either format works.

### Calling the template method

```rust
fn main() {
    let importer = CsvImporter;

    importer.import("1,2,3").unwrap();
}
```

The caller invokes only `import`.

It does not manually call `parse`, `validate`, `store`, and `report`. Their ordering is already defined by the trait's default method.

This is the central benefit: the workflow's structure is not duplicated across implementations.

### What does the trait default method actually provide?

A Rust trait can define methods that have default implementations.

For example:

```rust
trait Processor {
    fn process(&self) {
        println!("default processing");
    }
}
```

An implementing type can use that default implementation without writing its own `process` method.

It can also override the method:

```rust
struct CustomProcessor;

impl Processor for CustomProcessor {
    fn process(&self) {
        println!("custom processing");
    }
}
```

In Template Method, the default method represents the shared algorithm, while required trait methods represent the operations that vary.

An important distinction: Rust trait default methods are not equivalent to Java class inheritance. They provide reusable behavior through a trait contract, not inherited object state or a class hierarchy.

## 4. Hook design and workflow invariants

A template method is only useful when the workflow has a meaningful sequence that should remain consistent.

The shared workflow should own the decisions that must not vary accidentally.

For example, consider these two sequences:

```text
Parse → Validate → Store → Report
```

```text
Parse → Store → Validate → Report
```

They may look almost identical, but their behavior is fundamentally different.

The second sequence can store invalid data before discovering the validation failure.

If every importer independently decides the sequence, the application cannot guarantee that all implementations follow the same rules.

The template method centralizes that decision.

### Required hooks versus optional hooks

Not every workflow step needs to be customizable.

A required hook is an operation that every implementation must provide.

An optional hook can have a default implementation.

For example, suppose most importers do not need additional preparation:

```rust
trait Importer {
    fn parse(&self, input: &str) -> Result<Vec<u64>, &'static str>;

    fn prepare(&self) -> Result<(), &'static str> {
        Ok(())
    }

    fn store(&self, rows: &[u64]) -> Result<(), &'static str>;

    fn import(&self, input: &str) -> Result<(), &'static str> {
        self.prepare()?;

        let rows = self.parse(input)?;

        self.store(&rows)?;

        Ok(())
    }
}
```

The `prepare` method is an optional hook. Implementations can override it when preparation is necessary.

However, optional hooks should be introduced deliberately.

Adding a large number of hooks can make the interface difficult to understand. It can also turn a simple workflow into a framework with too many customization points.

A useful design question is:

**Does this step genuinely need to vary between implementations?**

If not, it probably belongs directly inside the template method.

### Preserve important invariants

Suppose every importer must validate records before storage.

It would be dangerous to let individual implementations decide whether validation happens.

A safer design keeps that operation inside the template:

```rust
fn import(&self, input: &str) -> Result<(), &'static str> {
    let rows = self.parse(input)?;

    self.validate(&rows)?;

    self.store(&rows)?;

    Ok(())
}
```

The workflow owns the ordering. Implementations own the individual behavior.

This separation is what makes the pattern useful.

## 5. Error handling and failure ordering

The original import example uses `Result` because any step can fail.

The `?` operator propagates an error to the caller and stops the remaining workflow.

For example:

```rust
fn import(&self, input: &str) -> Result<(), &'static str> {
    let rows = self.parse(input)?;

    self.validate(&rows)?;

    self.store(&rows)?;

    self.report(rows.len());

    Ok(())
}
```

If parsing fails:

- Validation does not execute.
- Storage does not execute.
- Reporting does not execute.

If validation fails:

- Storage does not execute.
- Reporting does not execute.

If storage fails:

- Reporting does not execute.

The sequence therefore defines not only the order of successful operations but also the behavior when a step fails.

### Why hook errors matter

A hook that performs an operation capable of failing should communicate that failure.

For example, storage might fail because:

- the database is unavailable;
- a transaction is rejected;
- a constraint is violated;
- the storage system runs out of capacity.

Returning `Result` allows the template method to propagate those failures.

A hook should not silently ignore a failure that makes the overall workflow unsuccessful.

### Side effects and partial completion

There is a more subtle problem.

Suppose storage succeeds but reporting fails.

The records have already been stored, even though the overall operation might not have completed every intended step.

In our example, `report` returns `()`, so it cannot fail. A real reporting operation might send a notification, write an audit record, or update an external service.

This raises an important architectural question:

**Does failure in a later step mean the earlier steps must be undone?**

Not necessarily.

If storage and reporting are independent side effects, the workflow might accept that storage succeeded even when reporting failed.

If the steps must succeed or fail together, they need a stronger consistency mechanism, such as a database transaction or an explicitly designed compensation process.

Template Method defines execution order. It does not automatically provide transactions, rollback, or atomicity.

These concerns belong to the workflow's broader architecture.

## 6. Generic workflow functions and closures

A trait is not the only way to implement Template Method.

Sometimes the workflow is shared, but the varying operations are simple functions that do not need a dedicated type or trait.

In that situation, a generic function with closures can be more direct.

Consider:

```rust
fn import_workflow<P, V, S, R>(
    input: &str,
    parse: P,
    validate: V,
    store: S,
    report: R,
) -> Result<(), &'static str>
where
    P: Fn(&str) -> Result<Vec<u64>, &'static str>,
    V: Fn(&[u64]) -> Result<(), &'static str>,
    S: Fn(&[u64]) -> Result<(), &'static str>,
    R: Fn(usize),
{
    let rows = parse(input)?;

    validate(&rows)?;

    store(&rows)?;

    report(rows.len());

    Ok(())
}
```

The workflow controls the order, while the caller supplies the operations.

An example invocation:

```rust
fn main() {
    import_workflow(
        "1,2,3",
        |input| {
            input
                .split(',')
                .map(|value| {
                    value.parse().map_err(|_| "invalid input")
                })
                .collect()
        },
        |rows| {
            if rows.is_empty() {
                Err("no rows")
            } else {
                Ok(())
            }
        },
        |rows| {
            println!("storing {} records", rows.len());
            Ok(())
        },
        |count| {
            println!("imported {count} records");
        },
    )
    .unwrap();
}
```

The same invariant sequence is preserved.

The difference is how the varying behavior is represented:

- The trait version associates the operations with an implementing type.
- The closure version receives the operations directly as arguments.

### Why use generics?

Each closure has its own anonymous concrete type.

Generic parameters allow the compiler to accept these different closure types without requiring a shared trait object.

This normally allows static dispatch and gives the compiler opportunities to inline calls.

The trade-off is that the function can become difficult to read when it accepts many callbacks.

If a workflow has a large number of operations, a dedicated trait or configuration type may communicate its structure more clearly.

### Closures and captured state

Closures can capture values from their surrounding environment.

For example:

```rust
let storage_name = String::from("primary database");

let store = |rows: &[u64]| -> Result<(), &'static str> {
    println!("storing {} records in {storage_name}", rows.len());
    Ok(())
};
```

This is useful when a workflow needs access to configuration or other state.

Rust closures can implement different call traits:

- `Fn` allows repeated calls through shared access.
- `FnMut` allows repeated calls that may mutate captured state.
- `FnOnce` allows a call that may consume captured values.

The example uses `Fn` because each hook is called through shared access and does not need to mutate its captured environment.

If a workflow needs mutable callback state, its generic bounds can use `FnMut` instead.

This is an important practical distinction: closure-based workflows are not restricted to stateless operations.

## 7. Trait-based Template Method versus closure-based workflows

Both approaches can implement the same fundamental design.

Their differences concern organization, reuse, and the relationship between the workflow and its operations.

| Concern | Trait with default method | Generic function with closures |
|---|---|---|
| Workflow location | Trait default method | Generic function |
| Variable operations | Required or overridden methods | Callback arguments |
| State | Can belong to implementing type | Can be captured by closures |
| Reuse | Convenient for a family of implementations | Convenient for individual workflows |
| Interface | Explicit trait contract | Function parameters and bounds |
| Extensibility | New implementations can provide the trait | Callers provide new callbacks |
| Complexity | Useful when behavior forms a meaningful abstraction | Useful when callbacks remain manageable |

### When the trait approach is preferable

Use a trait when:

- several types represent different implementations of the same workflow;
- the operations form a coherent interface;
- implementations need their own configuration or state;
- the shared workflow is a meaningful part of the abstraction;
- you want to make required operations explicit through a trait contract.

For example, CSV and JSON importers naturally form a family of import implementations.

### When the closure approach is preferable

Use a generic function with closures when:

- the workflow is relatively small;
- its hooks are independent operations;
- callers need to supply behavior for a particular invocation;
- introducing a dedicated trait would add unnecessary abstraction;
- captured configuration makes callbacks convenient.

A small data-processing pipeline may not need a named importer type at all.

### When neither is necessary

Do not introduce Template Method merely because several operations execute sequentially.

If a workflow has one implementation and no meaningful variation, an ordinary function is often the clearest solution.

A pattern should solve an actual design problem, not create one.

## 8. Default methods can hide orchestration

Trait default methods are useful, but they can also become a source of complexity.

Consider a trait with a large default workflow:

```rust
trait Importer {
    fn parse(&self, input: &str) -> Result<Vec<u64>, &'static str>;

    fn validate(&self, rows: &[u64]) -> Result<(), &'static str>;

    fn store(&self, rows: &[u64]) -> Result<(), &'static str>;

    fn report(&self, count: usize);

    fn import(&self, input: &str) -> Result<(), &'static str> {
        // Many conditions, retries, callbacks,
        // configuration checks, and side effects...
        todo!()
    }
}
```

The problem is not that the method has a default implementation.

The problem is that the trait now hides a large amount of orchestration behind one apparently simple operation.

An implementation might only need to provide four hooks, but its behavior is controlled by a complicated method that is difficult to inspect.

This can make debugging and testing harder.

### Fragile default-method design

A fragile design often has one or more of these characteristics:

- The default method performs too many unrelated responsibilities.
- Hooks depend on undocumented execution order.
- Overriding a method accidentally bypasses an important invariant.
- A hook silently assumes that another hook has already executed.
- Errors are ignored or converted into success.
- Implementations need to understand hidden internal details to behave correctly.

A good template method should make its sequence visible.

The shared algorithm should be small enough that a reader can understand its control flow without navigating a large framework.

### A useful alternative: explicit orchestration

Sometimes the workflow deserves its own type or service rather than a large trait default method.

For example:

```rust
struct ImportService<I> {
    importer: I,
}
```

The service can coordinate parsing, validation, storage, and reporting through explicitly injected dependencies.

This approach becomes useful when the workflow has many collaborators, configuration options, or infrastructure concerns.

The pattern's central principle remains the same: shared orchestration should have a clear owner.

## 9. Testing Template Method workflows

Template Method creates two testing responsibilities:

1. Test the individual hooks.
2. Test the complete workflow and its ordering.

Testing only the final output may miss an important problem: the operations could be executing in the wrong sequence.

### Testing individual hooks

A parser can be tested independently:

```rust
#[test]
fn parses_csv_values() {
    let importer = CsvImporter;

    let rows = importer.parse("10,20,30").unwrap();

    assert_eq!(rows, vec![10, 20, 30]);
}
```

This test checks parsing without involving storage or reporting.

Validation can also be tested independently:

```rust
#[test]
fn rejects_empty_input() {
    let importer = CsvImporter;

    assert!(importer.validate(&[]).is_err());
}
```

These tests help isolate errors in individual implementations.

### Testing workflow ordering

To verify orchestration, use a test implementation that records which hooks were called.

For example, imagine a test importer with an internal event log:

```rust
struct TestImporter {
    events: std::cell::RefCell<Vec<&'static str>>,
}
```

Each hook records its execution:

```rust
fn parse(&self, _: &str) -> Result<Vec<u64>, &'static str> {
    self.events.borrow_mut().push("parse");
    Ok(vec![1, 2])
}
```

The other hooks record `"validate"`, `"store"`, and `"report"`.

After calling `import`, the test can assert that the event log contains:

```rust
vec!["parse", "validate", "store", "report"]
```

This verifies the workflow's most important invariant: execution order.

A further test should make parsing fail and verify that validation, storage, and reporting never execute.

Another should make validation fail and verify that storage and reporting are skipped.

The objective is to test not only what the workflow produces, but also what it promises not to do after a failure.

## 10. Template Method and Strategy: an important distinction

Both patterns separate some part of an algorithm from the code that uses it. However, they solve different problems.

**Strategy** makes an algorithm interchangeable.

For example, a checkout system can select between standard shipping and flat-rate shipping.

The caller chooses which rule to use.

**Template Method** keeps the overall algorithm fixed while allowing individual steps to vary.

For example, an import system always parses, validates, stores, and reports, but the parsing and storage implementations can differ.

Compare their structures:

```text
Strategy

        Operation
            |
            v
     Selected Strategy
            |
            v
      Algorithm
```

```text
Template Method

      Shared Workflow
            |
            v
          Step 1
            |
            v
          Step 2
            |
            v
          Step 3
```

The distinction is about where variation occurs:

- Strategy varies the algorithm selected for an operation.
- Template Method varies selected steps inside a stable algorithm.

A system can use both patterns, but they should not be confused.

## 11. When to use Template Method

Template Method is useful when:

- several implementations share the same overall workflow;
- the order of operations is important;
- some steps vary independently;
- you want one place to enforce workflow invariants;
- duplicated orchestration is becoming difficult to maintain.

Examples include:

- file import and export pipelines;
- document-processing workflows;
- data validation and persistence;
- report generation;
- request-processing pipelines;
- build and deployment workflows.

However, it is not always the right abstraction.

Avoid it when:

- there is only one implementation;
- the workflow has no meaningful variation;
- a simple function already communicates the sequence clearly;
- the number of hooks makes the interface difficult to understand;
- a trait default method would hide more complexity than it removes.

The goal is not to maximize reuse. The goal is to make shared rules and variable behavior easier to reason about.

## 12. Common mistakes

### 1. Allowing implementations to control the sequence

If every importer independently decides when to parse, validate, and store, the shared workflow is not actually centralized.

Keep invariant ordering inside the template method.

### 2. Creating hooks for every operation

Not every line needs to become a customizable method.

Too many hooks create unnecessary abstraction and make the interface harder to understand.

Expose only the operations that genuinely vary.

### 3. Hiding important side effects

A hook that writes to a database or sends an external request is not equivalent to a harmless calculation.

Document meaningful side effects and propagate failures appropriately.

### 4. Ignoring failure ordering

A workflow should define what happens when an operation fails.

Use `Result` and `?` where appropriate, and consider whether partial side effects need transactions or compensation.

### 5. Using a trait when a function is enough

A generic function with closures may be simpler when the workflow has only a few independent callbacks.

Do not introduce a trait merely to make the code look more object-oriented.

### 6. Building a framework around a small workflow

A complicated system of hooks, configuration, lifecycle methods, and extension points can be harder to maintain than the duplicated code it was intended to replace.

Start with the smallest abstraction that makes the invariant sequence explicit.

## 13. Exercises

### Exercise 1: Add validation and persistence hooks

Extend the import workflow with separate validation and persistence operations.

Requirements:

- Parsing must happen first.
- Validation must happen before persistence.
- Reporting must happen only after successful persistence.
- A failure in any earlier step must stop subsequent steps.

Explain why the ordering matters.

### Exercise 2: Compare traits and closures

Implement the same import workflow twice:

1. Using a trait with a default `import` method.
2. Using a generic function with closure parameters.

Compare:

- readability;
- state management;
- extensibility;
- testing;
- amount of abstraction.

Which approach would you choose for a system with many importer types? Why?

### Exercise 3: Test invalid parsing

Create an input that contains an invalid value.

Verify that:

- parsing returns an error;
- validation does not execute;
- persistence does not execute;
- reporting does not execute.

Explain how the `?` operator helps enforce this behavior.

### Exercise 4: Identify a fragile default-method risk

Imagine a trait whose default workflow contains many conditional branches and invokes several overridable hooks.

Identify one way an implementation could accidentally violate an important workflow invariant.

Suggest a design change that makes the invariant easier to preserve.

### Exercise 5: Document hook ordering

Write a short contract for an importer implementation.

It should describe:

- which hooks are required;
- which hooks are optional;
- the order in which hooks execute;
- which hooks can fail;
- which hooks produce side effects;
- what happens when a hook returns an error.

Explain why documenting these details matters when several developers implement the same trait.

### Exercise 6: Add an optional preparation step

Introduce a `prepare` hook with a default implementation that does nothing.

Make the template method invoke it before parsing.

Explain when a default implementation is preferable to requiring every importer to provide an empty method.

### Exercise 7: Design a report-generation workflow

Imagine a report generator supporting HTML and plain-text output.

Both formats must follow this sequence:

1. Collect data.
2. Validate the data.
3. Format the report.
4. Write the result.

Design a Template Method implementation.

Identify which operations should be shared and which should be customizable. Explain whether a trait or a generic function is more appropriate.

## Chapter summary

Template Method defines a stable sequence of operations while allowing selected steps to vary.

In Rust, the pattern can be implemented using trait default methods and required hooks. A generic function with closures can express the same design when the varying operations are independent callbacks.

The most important design decision is identifying what must remain invariant and what genuinely needs customization.

A well-designed template method:

- makes workflow ordering explicit;
- keeps important invariants in one place;
- propagates failures correctly;
- exposes only meaningful customization points;
- remains simple enough to understand and test.

**The key principle: centralize the sequence, not necessarily every operation.**
