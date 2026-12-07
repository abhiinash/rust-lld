# Chapter 44

# Ownership-Driven Architecture

## Learning objectives
- assign state ownership to components;
- move data across boundaries instead of borrowing shared state;
- use ownership to remove synchronization;
- identify when sharing is a requirement;
- preserve invariants while transferring resources.

## The service that receives borrowed state forever

A processing service stores `&Data` references in every stage. Lifetime annotations spread through the graph, and no stage owns a document sufficiently to publish it safely.

```rust
#[derive(Debug)]
struct Document { text: String }

struct Stage;
impl Stage {
    fn normalize(mut document: Document) -> Document {
        document.text = document.text.trim().to_owned();
        document
    }
}

fn main() {
    let document = Document { text: "  hello  ".to_owned() };
    let document = Stage::normalize(document);
    println!("{:?}", document);
}
```

Ownership moves once. Each stage can mutate without locks or reference lifetimes.

## Ownership reduces aliasing

Mutable aliasing is constrained by Rust. An owned state transition can replace a mutable object graph:

```rust
struct Pipeline;
impl Pipeline {
    fn run(&self, mut value: u64) -> u64 { value += 1; value }
}
```

Borrowed data is preferable for short read-only operations. Owned data is preferable when a component becomes the producer or owner of a result.

## Architectural trade-offs

- Owned values simplify lifetime relationships.
- Cloning can hide cost; use move semantics and return values.
- Shared ownership is justified for immutable or synchronized resources.
- Lifetimes should express legitimate reference scopes, not every function parameter.

## Exercises
1. Convert shared mutable state to ownership transfer.
2. Identify one unavoidable borrow in a system.
3. Measure a clone that could become a move.
4. Explain why moving a database row helps an audit pipeline.
5. Draw ownership arrows across an import system.

## Chapter summary

Ownership-driven architecture makes state and lifetime responsibilities visible. Prefer moves for durable state changes, borrowed views for short read-only operations, and shared ownership only for genuinely shared resources.
