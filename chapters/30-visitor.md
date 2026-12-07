
# Chapter 30

# Visitor: Adding Operations Without Reopening Models

## Learning objectives

By the end of this chapter, you should be able to:

- add operations across a family of related variants without placing every operation inside the data types;
- understand the Visitor pattern and the idea of double dispatch;
- implement visitor-style dispatch using Rust traits and enums;
- distinguish dispatch from traversal through recursive data structures;
- compare Visitor with ordinary enum matching and algebraic data types;
- understand the trade-offs between closed and open type families;
- decide when Visitor is useful and when it introduces unnecessary complexity.

## 1. The problem: one data model, many operations

Imagine a document-processing application.

A document contains several kinds of elements:

- paragraphs containing text;
- images containing binary data;
- tables containing rows of information.

Initially, the application only needs to display these elements. Later, requirements grow. It must also:

- extract all readable text;
- estimate document size;
- validate document contents;
- export the document into different formats;
- calculate statistics about its structure.

Each operation needs to understand the different kinds of document elements.

A text extractor behaves differently for a paragraph, an image, and a table. A size calculator also needs different logic for each of those variants.

The challenge is that the document model and the operations evolve at different rates.

One approach is to place every operation directly inside the data model:

```rust
enum DocumentNode {
    Paragraph(String),
    Image { bytes: u64 },
    Table(Vec<String>),
}

impl DocumentNode {
    fn extract_text(&self) -> String {
        match self {
            DocumentNode::Paragraph(text) => text.clone(),
            DocumentNode::Image { .. } => String::new(),
            DocumentNode::Table(rows) => rows.join(" "),
        }
    }

    fn size_bytes(&self) -> u64 {
        match self {
            DocumentNode::Paragraph(text) => text.len() as u64,
            DocumentNode::Image { bytes } => *bytes,
            DocumentNode::Table(rows) => {
                rows.iter().map(|row| row.len() as u64).sum()
            }
        }
    }
}
```

This is perfectly reasonable for a small model.

However, imagine adding twenty more operations. The `DocumentNode` implementation could become responsible for text extraction, rendering, validation, exporting, analytics, and many other unrelated concerns.

The data model gradually becomes a collection of operations rather than a clear representation of document structure.

We could instead create separate functions for every operation. That is also a reasonable option, particularly in Rust. But for some systems, we want a more explicit abstraction that groups operations across the entire family of variants.

This is the design problem addressed by Visitor.

## 2. Understanding the Visitor pattern

**Visitor is a behavioral design pattern that represents an operation separately from the structure of the objects on which it operates.**

Instead of placing every operation inside the document model, we define external visitors.

For example:

```text
Document Model
    |
    +-- Paragraph
    |
    +-- Image
    |
    +-- Table
```

Different visitors operate on the same model:

```text
                 Document Model
                       |
          +------------+------------+
          |            |            |
          v            v            v
      Paragraph      Image        Table
          |            |            |
          +------------+------------+
                       |
          +------------+------------+
          |            |            |
          v            v            v
     Text Extractor  Size Calculator  Validator
```

The model represents the data. Each visitor represents an operation over that data.

This separation can be useful when the document structure is relatively stable but the operations performed on it continue to grow.

### The central trade-off

Visitor makes adding a new operation easier because a new visitor can implement the existing visitor interface.

However, adding a new variant to the model becomes more expensive because every visitor may need to understand that new variant.

This is the most important trade-off in the pattern:

- Adding operations becomes easier.
- Adding element types becomes harder.

Visitor is therefore most appropriate when operations change more frequently than the underlying structure.

## 3. Understanding double dispatch

The traditional Visitor pattern is closely associated with a concept called **double dispatch**.

To understand it, first consider ordinary method dispatch.

A method call generally selects behavior based on the receiver's type.

For example:

```rust
trait Renderer {
    fn render(&self);
}

struct HtmlRenderer;

impl Renderer for HtmlRenderer {
    fn render(&self) {
        println!("rendering HTML");
    }
}
```

Calling `render` on an `HtmlRenderer` selects its implementation.

Visitor introduces another dimension: the operation must also depend on the type of element being visited.

Suppose we have:

- a `TextExtractor` visitor;
- a `Paragraph` node;
- an `Image` node;
- a `Table` node.

The system needs to select behavior based on both:

1. Which visitor is executing?
2. Which element is being visited?

Conceptually:

```text
Visitor type + Element type
            |
            v
     Specific operation
```

In traditional object-oriented implementations, this is achieved through two method calls:

1. The element accepts a visitor.
2. The element invokes the visitor method corresponding to its own concrete type.

The first call selects the visitor implementation. The second selects the operation for the particular element type.

That is the basic idea behind double dispatch.

Rust does not need class inheritance to express this structure. Traits and enums can implement the same intention.

## 4. Implementing Visitor with Rust traits and enums

Let's return to the document model.

First, define the different document elements:

```rust
#[derive(Debug)]
enum DocumentNode {
    Paragraph(String),
    Image {
        bytes: u64,
    },
    Table(Vec<String>),
}
```

The enum represents a closed family of document elements.

Next, define the visitor interface:

```rust
trait Visitor {
    fn visit_paragraph(&mut self, text: &str);

    fn visit_image(&mut self, bytes: u64);

    fn visit_table(&mut self, rows: &[String]);
}
```

Every visitor must define what happens when it encounters each kind of node.

Now implement the dispatch mechanism:

```rust
impl DocumentNode {
    fn accept(&self, visitor: &mut impl Visitor) {
        match self {
            DocumentNode::Paragraph(text) => {
                visitor.visit_paragraph(text);
            }

            DocumentNode::Image { bytes } => {
                visitor.visit_image(*bytes);
            }

            DocumentNode::Table(rows) => {
                visitor.visit_table(rows);
            }
        }
    }
}
```

The `accept` method determines which visitor method to invoke.

The visitor does not need to inspect the enum itself. It receives the appropriate operation call.

Notice the division of responsibilities:

- `DocumentNode` knows which kind of element it represents.
- `Visitor` defines operations for the different element kinds.
- A concrete visitor decides what each operation actually does.

This is the core Visitor structure.

### Implementing a text extractor

Now create a visitor that extracts readable text:

```rust
struct TextExtractor {
    text: String,
}

impl Visitor for TextExtractor {
    fn visit_paragraph(&mut self, text: &str) {
        self.text.push_str(text);
    }

    fn visit_image(&mut self, _: u64) {
        // Images do not contribute readable text.
    }

    fn visit_table(&mut self, rows: &[String]) {
        self.text.push_str(&rows.join(" "));
    }
}
```

The visitor maintains its own state in `text`.

It knows how to process each node type, but it does not own the document model.

Use it:

```rust
fn main() {
    let node = DocumentNode::Paragraph("Hello".to_owned());

    let mut visitor = TextExtractor {
        text: String::new(),
    };

    node.accept(&mut visitor);

    assert_eq!(visitor.text, "Hello");
}
```

The document node dispatches to the correct method, and the visitor updates its own state.

This is the same central example introduced in the original chapter, now with the responsibilities made explicit.

## 5. Adding more operations

The main benefit becomes clearer when we add another operation.

Suppose the application needs to estimate the total size of document elements.

We can create a separate visitor:

```rust
struct SizeCalculator {
    total_bytes: u64,
}

impl Visitor for SizeCalculator {
    fn visit_paragraph(&mut self, text: &str) {
        self.total_bytes += text.len() as u64;
    }

    fn visit_image(&mut self, bytes: u64) {
        self.total_bytes += bytes;
    }

    fn visit_table(&mut self, rows: &[String]) {
        for row in rows {
            self.total_bytes += row.len() as u64;
        }
    }
}
```

The visitor uses a different algorithm, but it operates on the same document elements.

The document model does not need a new `size_bytes` method.

A third visitor could validate the content:

```rust
struct DocumentValidator {
    valid: bool,
}

impl Visitor for DocumentValidator {
    fn visit_paragraph(&mut self, text: &str) {
        if text.trim().is_empty() {
            self.valid = false;
        }
    }

    fn visit_image(&mut self, bytes: u64) {
        if bytes == 0 {
            self.valid = false;
        }
    }

    fn visit_table(&mut self, rows: &[String]) {
        if rows.is_empty() {
            self.valid = false;
        }
    }
}
```

Now three separate operations exist:

- text extraction;
- size calculation;
- validation.

Each operation has its own state and implementation.

The document model remains focused on representing document elements.

### Why this separation matters

Imagine a large application where different teams work on rendering, analytics, validation, and exporting.

If all those operations live inside the document model, changes to one area can affect code maintained by another team.

Visitor provides a way to group each cross-cutting operation into its own implementation.

However, this is not free. Every visitor must implement the methods required by the visitor interface, even when an operation does nothing for a particular node type.

That becomes important when deciding whether the pattern is worthwhile.

## 6. Dispatch is not the same as traversal

There is a subtle but important distinction in Visitor implementations.

**Dispatch determines which operation is invoked for a node. Traversal determines which nodes are visited.**

The original example calls `accept` on one `DocumentNode`:

```rust
node.accept(&mut visitor);
```

That is enough to demonstrate dispatch, but a real document usually contains multiple nodes and may contain nested structures.

Consider a document:

```text
Document
  |
  +-- Paragraph
  |
  +-- Image
  |
  +-- Table
  |
  +-- Paragraph
```

We need a way to visit every element.

A simple document container can provide that traversal:

```rust
struct Document {
    nodes: Vec<DocumentNode>,
}

impl Document {
    fn accept(&self, visitor: &mut impl Visitor) {
        for node in &self.nodes {
            node.accept(visitor);
        }
    }
}
```

Now a visitor can process the complete document:

```rust
fn main() {
    let document = Document {
        nodes: vec![
            DocumentNode::Paragraph("Hello".to_owned()),
            DocumentNode::Image { bytes: 1024 },
            DocumentNode::Table(vec![
                "Name".to_owned(),
                "Age".to_owned(),
            ]),
        ],
    };

    let mut extractor = TextExtractor {
        text: String::new(),
    };

    document.accept(&mut extractor);

    assert_eq!(extractor.text, "HelloName Age");
}
```

The `Document` controls iteration. Each node controls dispatch.

This separation is useful because traversal and operation logic are different responsibilities.

### Recursive document structures

Now imagine that tables can contain other document elements, or that documents can contain sections that themselves contain documents.

The structure becomes recursive:

```text
Document
  |
  +-- Section
  |     |
  |     +-- Paragraph
  |     |
  |     +-- Image
  |
  +-- Section
        |
        +-- Table
```

A visitor may need to traverse nested elements.

One approach is to let the traversal function recursively visit children:

```rust
enum DocumentNode {
    Paragraph(String),
    Image { bytes: u64 },
    Table(Vec<String>),
    Section(Vec<DocumentNode>),
}
```

The visitor interface gains another operation:

```rust
trait Visitor {
    fn visit_paragraph(&mut self, text: &str);
    fn visit_image(&mut self, bytes: u64);
    fn visit_table(&mut self, rows: &[String]);
    fn visit_section(&mut self);
}
```

The dispatch implementation can recurse into sections:

```rust
impl DocumentNode {
    fn accept(&self, visitor: &mut impl Visitor) {
        match self {
            DocumentNode::Paragraph(text) => {
                visitor.visit_paragraph(text);
            }

            DocumentNode::Image { bytes } => {
                visitor.visit_image(*bytes);
            }

            DocumentNode::Table(rows) => {
                visitor.visit_table(rows);
            }

            DocumentNode::Section(children) => {
                visitor.visit_section();

                for child in children {
                    child.accept(visitor);
                }
            }
        }
    }
}
```

This example demonstrates a simple traversal policy: visiting a section also visits its children.

In a larger application, traversal may deserve its own function or abstraction. For example, a visitor might need to skip hidden sections, stop after an error, or process children in a particular order.

The important lesson is that Visitor does not automatically solve traversal. You must decide how the model is walked.

## 7. The enum match alternative

Rust has a particularly useful alternative to the traditional Visitor pattern: exhaustive matching on enums.

Recall the document model:

```rust
enum DocumentNode {
    Paragraph(String),
    Image { bytes: u64 },
    Table(Vec<String>),
}
```

We can implement text extraction directly:

```rust
fn text(node: &DocumentNode) -> String {
    match node {
        DocumentNode::Paragraph(text) => text.clone(),

        DocumentNode::Image { .. } => String::new(),

        DocumentNode::Table(rows) => rows.join(" "),
    }
}
```

This is straightforward and idiomatic Rust.

There is no visitor trait, no `accept` method, and no separate visitor type.

For a closed enum, the compiler checks that every variant is handled.

If a new variant is added:

```rust
enum DocumentNode {
    Paragraph(String),
    Image { bytes: u64 },
    Table(Vec<String>),
    Video { duration_seconds: u64 },
}
```

An exhaustive `match` that does not handle `Video` produces a compile-time error.

That is a significant advantage. The compiler helps identify every operation that needs to account for the new variant.

### Why enum matching is often preferable

When the family of variants is closed and the operations are simple standalone functions, ordinary enum matching is usually the better choice.

For example:

```rust
fn size_bytes(node: &DocumentNode) -> u64 {
    match node {
        DocumentNode::Paragraph(text) => text.len() as u64,

        DocumentNode::Image { bytes } => *bytes,

        DocumentNode::Table(rows) => {
            rows.iter()
                .map(|row| row.len() as u64)
                .sum()
        }

        DocumentNode::Video { duration_seconds } => {
            duration_seconds * 1_000
        }
    }
}
```

Each function clearly expresses one operation.

This approach also makes the dependency on the complete variant set explicit.

Visitor is not automatically better just because several operations exist.

If an enum and a handful of functions are easier to understand, use them.

## 8. Closed and open type families

The Visitor pattern becomes easier to evaluate when we understand the distinction between closed and open type families.

### Closed type families

A closed family has a known, finite set of variants.

Rust enums are a natural example:

```rust
enum Shape {
    Circle { radius: f64 },
    Rectangle { width: f64, height: f64 },
    Triangle { base: f64, height: f64 },
}
```

The compiler knows all possible variants.

When matching on the enum, Rust can check whether every variant is handled.

This is useful when the domain is controlled by the application and new variants should require deliberate changes to existing operations.

### Open type families

An open family allows new implementations to be introduced without modifying the original defining module.

Traits and trait objects are common ways to express this in Rust.

For example:

```rust
trait Shape {
    fn area(&self) -> f64;
}

struct Circle {
    radius: f64,
}

impl Shape for Circle {
    fn area(&self) -> f64 {
        std::f64::consts::PI * self.radius * self.radius
    }
}
```

Another module or crate can define a new type and implement `Shape`, subject to Rust's trait-coherence rules.

This makes the family extensible.

However, a consumer that uses `dyn Shape` cannot exhaustively enumerate every possible concrete implementation.

It must rely on the trait's defined operations.

### The Visitor trade-off

A classic Visitor interface lists one method per element type:

```rust
trait Visitor {
    fn visit_circle(&mut self, circle: &Circle);
    fn visit_rectangle(&mut self, rectangle: &Rectangle);
}
```

That design assumes the element family is known.

Adding another element type requires changing the visitor interface and updating implementations.

This is why Visitor is naturally associated with a closed set of element types.

An open trait-object hierarchy can be extended with new implementations, but it cannot provide the same exhaustive visitor interface over every possible concrete type.

The two approaches solve different extension problems:

| Design | Adding a new operation | Adding a new element type |
|---|---|---|
| Closed enum with `match` | Add another function or match | Update existing exhaustive matches |
| Classic Visitor | Add another visitor implementation | Update visitor interface and implementations |
| Open trait-object hierarchy | Add behavior through existing trait capabilities or new abstractions | Add a new implementation without modifying the trait |

There is no universal winner. The right design depends on which dimension of the system is expected to change more frequently.

## 9. Mutable visitors and accumulated state

A visitor often needs to maintain state while processing several elements.

For example, a size calculator accumulates the total size of all visited nodes.

This is why the visitor methods commonly take `&mut self`:

```rust
trait Visitor {
    fn visit_paragraph(&mut self, text: &str);
    fn visit_image(&mut self, bytes: u64);
    fn visit_table(&mut self, rows: &[String]);
}
```

The mutable reference allows the visitor to update its internal state.

Consider the following lifecycle:

```text
Create visitor
      |
      v
Visit paragraph
      |
      v
Update visitor state
      |
      v
Visit image
      |
      v
Update visitor state
      |
      v
Visit table
      |
      v
Update visitor state
      |
      v
Read final result
```

The document nodes remain unchanged, while the visitor accumulates information.

This separation is useful for:

- counting elements;
- calculating totals;
- collecting extracted text;
- recording validation errors;
- generating output;
- building indexes.

However, mutable visitors should have a clear ownership and execution model.

If multiple threads need to process the same visitor concurrently, shared mutation introduces synchronization concerns. In many cases, independent visitors per task followed by result aggregation are simpler.

## 10. Returning results from visitors

The previous examples store results inside the visitor.

That is not the only possible design.

A visitor can also be defined to return a value from each operation.

For example:

```rust
trait Visitor {
    type Output;

    fn visit_paragraph(&mut self, text: &str) -> Self::Output;

    fn visit_image(&mut self, bytes: u64) -> Self::Output;

    fn visit_table(&mut self, rows: &[String]) -> Self::Output;
}
```

The associated type `Output` allows each visitor implementation to choose its result type.

A text extractor might use `String`.

A validation visitor might use `Result<(), ValidationError>`.

A size calculator might use `u64`.

The `accept` method can return the visitor's output:

```rust
impl DocumentNode {
    fn accept<V: Visitor>(&self, visitor: &mut V) -> V::Output {
        match self {
            DocumentNode::Paragraph(text) => {
                visitor.visit_paragraph(text)
            }

            DocumentNode::Image { bytes } => {
                visitor.visit_image(*bytes)
            }

            DocumentNode::Table(rows) => {
                visitor.visit_table(rows)
            }
        }
    }
}
```

This is a more flexible interface when each visit produces a result.

There is an important limitation: the associated output type belongs to the visitor implementation. A visitor implementation chooses one output type for all node variants.

If each variant needs a different result type, a common result enum or another abstraction may be necessary.

For many simple operations, storing accumulated state in a mutable visitor is easier to understand.

## 11. Visitor versus methods on the data model

Another design question is whether an operation should be external at all.

Consider:

```rust
enum DocumentNode {
    Paragraph(String),
    Image { bytes: u64 },
    Table(Vec<String>),
}
```

An operation such as `is_empty` might be a natural responsibility of the model.

```rust
impl DocumentNode {
    fn is_empty(&self) -> bool {
        match self {
            DocumentNode::Paragraph(text) => text.is_empty(),
            DocumentNode::Image { bytes } => *bytes == 0,
            DocumentNode::Table(rows) => rows.is_empty(),
        }
    }
}
```

This method directly describes a property of the node.

Moving it into a separate visitor might make the design more complicated without improving separation.

By contrast, exporting an entire document into a specialized format may be a separate concern that deserves its own operation type.

A useful distinction:

- Behavior that expresses an intrinsic property of a model can naturally belong to the model.
- Cross-cutting operations that process many kinds of model elements may be better represented externally.

This is a design decision, not a rigid rule.

## 12. Trade-offs and common mistakes

### 1. Using Visitor when enum matching is simpler

Rust enums and exhaustive matching already provide a powerful way to implement operations over closed variant families.

If a standalone function with a `match` is easy to understand, use it.

Do not create visitor traits, dispatch methods, and additional types merely to follow a design pattern.

### 2. Forgetting that adding variants affects every visitor

A classic visitor interface contains methods for the known element types.

Adding a new element means updating the visitor interface and all implementations.

If new variants are expected frequently, Visitor may become expensive to maintain.

### 3. Confusing traversal with dispatch

An `accept` method can dispatch an operation for one node without automatically visiting an entire document.

Recursive structures need an explicit traversal policy.

Keep the two responsibilities clear.

### 4. Putting unrelated behavior into one visitor

A visitor should represent a coherent operation.

A visitor that extracts text, calculates billing costs, sends notifications, and writes database records is probably doing too much.

Separate operations when they have different responsibilities or lifecycles.

### 5. Making visitor interfaces unnecessarily large

If an operation does not meaningfully interact with a particular node type, a required no-op method may feel awkward.

That is not necessarily a problem, but if every implementation contains many meaningless methods, reconsider the abstraction.

### 6. Ignoring error handling

Validation, serialization, and external operations can fail.

A visitor that performs fallible work should communicate those failures rather than silently ignoring them.

Consider using a result-returning visitor interface or storing structured errors in the visitor.

### 7. Treating Visitor as a requirement for extensibility

Visitor is one possible design for separating operations from data structures.

Rust provides several other options:

- exhaustive enum matching;
- inherent methods;
- free functions;
- traits;
- generic algorithms;
- trait objects.

Choose based on the actual extension requirements.

## 13. When to use Visitor

Visitor is useful when:

- the element family is relatively stable;
- new operations are introduced more frequently than new element types;
- operations naturally span several element variants;
- keeping operation-specific state separate from the data model is valuable;
- a clear visitor interface improves organization.

Possible applications include:

- document processing;
- compiler abstract syntax trees;
- static analysis;
- syntax transformation;
- expression evaluation;
- serialization and export;
- validation across structured models.

A compiler AST is a particularly useful example.

A compiler may have a stable collection of syntax node types, while new operations continue to appear:

- type checking;
- code generation;
- optimization;
- linting;
- dependency analysis;
- pretty-printing.

These operations all need to inspect the same syntax structure, but they have different responsibilities.

Visitor can provide a way to organize them independently.

However, Rust compiler-style ASTs are also commonly processed using ordinary enum matching and recursive functions. The presence of an AST alone does not mean Visitor is necessary.

## 14. Exercises

### Exercise 1: Add byte-size calculation

Extend the document model with a visitor that calculates the total size of a document.

Requirements:

- paragraphs contribute their text length;
- images contribute their stored byte count;
- tables contribute the combined length of their rows.

Store the result inside the visitor.

### Exercise 2: Replace Visitor with enum matching

Implement text extraction using an ordinary function and exhaustive enum matching.

Compare it with the visitor implementation.

Discuss:

- number of types and methods;
- readability;
- ease of adding another operation;
- ease of adding another node variant;
- compiler assistance.

Explain which implementation you would choose for a small closed document model.

### Exercise 3: Add a new document node

Introduce a new variant:

```rust
Video {
    duration_seconds: u64,
}
```

List every part of the original Visitor design that must change.

Then compare those changes with the enum-matching implementation.

Explain why adding a new variant is a more expensive change in a classic Visitor design.

### Exercise 4: Implement validation with a mutable visitor

Create a visitor that checks:

- paragraphs are not empty;
- images have nonzero byte counts;
- tables contain at least one row.

The visitor should retain enough information to explain why validation failed.

Consider whether a Boolean is sufficient or whether a collection of validation errors would be more useful.

### Exercise 5: When is Visitor worse than a data method?

Consider an operation that determines whether a single document node is empty.

Would you implement it as:

1. an inherent method on `DocumentNode`;
2. a standalone function using `match`;
3. a Visitor implementation?

Explain your choice.

### Exercise 6: Separate traversal from dispatch

Extend the document model with a `Section` variant containing child nodes.

Implement traversal so that visiting a section also visits its children.

Explain which part of the code decides the traversal order and which part selects the visitor operation.

### Exercise 7: Design a compiler AST operation

Imagine an expression language containing:

- numeric literals;
- addition;
- multiplication;
- variable references.

The compiler needs to perform:

- expression evaluation;
- pretty-printing;
- variable collection.

Design a solution using either Visitor or enum matching.

Explain which parts of the model are stable and which parts are expected to evolve.

## Chapter summary

Visitor separates operations from the data structures on which they operate.

It is useful when a family of element types remains relatively stable while new operations continue to be introduced.

In the traditional design, elements dispatch to visitor methods, allowing behavior to depend on both the visitor and the element type. This is the central idea behind double dispatch.

Rust can express Visitor using traits and enums, but it also provides an especially direct alternative: exhaustive `match` expressions.

For closed enum families, ordinary matching is often simpler and more idiomatic.

Remember the central trade-off:

- Visitor makes adding operations easier.
- Visitor makes adding element types harder.

Choose it only when that trade-off matches the expected evolution of the system.

**The key principle: separate operations from data structures when their responsibilities and rates of change justify the additional abstraction.**

---

# Part IV Complete

You have now completed the behavioral design patterns section.

The chapters in this part covered different ways of organizing behavior, communication, state, and workflows:

| Chapter | Pattern | Central design problem |
|---|---|---|
| 20 | Chain of Responsibility | Passing a request through a sequence of handlers |
| 21 | Command | Representing requests as values |
| 22 | Interpreter | Representing and evaluating a small language |
| 23 | Iterator | Traversing collections without exposing their internal structure |
| 24 | Mediator | Coordinating interactions through a central component |
| 25 | Memento | Capturing and restoring previous state |
| 26 | Observer | Distributing notifications when something changes |
| 27 | State | Making valid state transitions govern behavior |
| 28 | Strategy | Selecting an interchangeable algorithm |
| 29 | Template Method | Defining a stable sequence with variable steps |
| 30 | Visitor | Adding operations across a stable family of variants |

The important outcome is not memorizing eleven pattern names. It is recognizing the different forms of design pressure:

- Who controls the flow of a request?
- Should an operation be represented as data?
- Who coordinates communication?
- How should state changes be constrained?
- Which parts of an algorithm should vary?
- Should operations live inside a model or outside it?

These questions will become increasingly important as we move from individual patterns toward application architecture.

# Part V — Modern Software Design

The next part shifts the focus from individual design patterns to larger architectural decisions.

We begin with **Chapter 31 — Dependency Injection in Rust**.

Instead of asking how to structure one operation, we will start examining how entire components are constructed, connected, and tested.
