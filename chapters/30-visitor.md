# Chapter 30

# Visitor: Adding Operations Without Reopening Models

## Learning objectives
- add operations across closed variant families;
- understand double dispatch and Rust alternatives;
- use traits, enums, and visitor methods;
- compare visitor with enum `match` and algebraic data types;
- recognize open versus closed type families.

## The document formats that need many operations

A document contains paragraphs, images, and tables. It may need rendering, text extraction, cost estimation, and validation. Each operation crosses all node types.

```rust
#[derive(Debug)]
enum DocumentNode { Paragraph(String), Image { bytes: u64 }, Table(Vec<String>) }

trait Visitor { fn visit_paragraph(&mut self, text: &str); fn visit_image(&mut self, bytes: u64); fn visit_table(&mut self, rows: &[String]); }

struct TextExtractor { text: String }
impl Visitor for TextExtractor {
    fn visit_paragraph(&mut self, text: &str) { self.text.push_str(text); }
    fn visit_image(&mut self, _: u64) {}
    fn visit_table(&mut self, rows: &[String]) { self.text.push_str(&rows.join(" ")); }
}

impl DocumentNode {
    fn accept(&self, visitor: &mut impl Visitor) {
        match self {
            DocumentNode::Paragraph(text) => visitor.visit_paragraph(text),
            DocumentNode::Image { bytes } => visitor.visit_image(*bytes),
            DocumentNode::Table(rows) => visitor.visit_table(rows),
        }
    }
}

fn main() {
    let mut visitor = TextExtractor { text: String::new() };
    DocumentNode::Paragraph("Hello".to_owned()).accept(&mut visitor);
    assert_eq!(visitor.text, "Hello");
}
```

Visitor makes operations external while node variants remain stable.

## Enum match alternative

```rust
fn text(node: &DocumentNode) -> String {
    match node {
        DocumentNode::Paragraph(text) => text.clone(),
        DocumentNode::Image { .. } => String::new(),
        DocumentNode::Table(rows) => rows.join(" "),
    }
}
```

If each operation is a standalone function and the variant set is closed, enum matching is usually simpler than Visitor.

## Open types

Visitor requires variants to expose `accept` methods or an exhaustive dispatch mechanism. Adding a variant requires updating every visitor. A trait-object hierarchy is open to new variants but cannot guarantee exhaustive handling of operations.

## Trade-offs

- Visitor centralizes a cross-cutting operation.
- Enum matching is simpler and idiomatic for Rust ADTs.
- Mutable visitors hold operation state.
- Recursive documents need explicit traversal.

## Exercises
1. Add byte-size calculation as a visitor.
2. Replace the visitor with enum matching and compare code changes.
3. Add a new document node and list affected files.
4. Implement validation with a mutable visitor.
5. Explain when visitor is worse than a data method.

## Chapter summary

Visitor is useful for operations over closed variant families when operations change more often than variants. In Rust, enum `match` often expresses the intent more directly. Use the visitor name only when external operation dispatch is genuinely valuable.

## Part IV complete

The next part connects patterns to modern application architecture: dependency injection, events, actors, plugins, middleware, repositories, DDD, and architectural boundaries.
