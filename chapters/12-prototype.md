# Chapter 12

# Prototype: Reusing Structure Without Reusing State

## Learning objectives

- distinguish cloning an object graph from creating a new object;
- understand `Clone`, `Rc`, `Arc`, and deep-copy ownership;
- identify mutable prototypes and hidden shared state;
- use templates and copy-on-write correctly;
- recognize when prototypes are unnecessary in Rust.

## The configuration template that leaks edits

A drawing application has templates for charts: axis labels, colors, series definitions, and mutable annotations. A user selects a template and modifies it. If the user edit mutates the template itself, later documents inherit unrelated changes.

```rust
#[derive(Clone, Debug)]
struct Chart {
    title: String,
    series: Vec<String>,
}

fn main() {
    let template = Chart {
        title: "Quarterly Summary".to_owned(),
        series: vec!["Revenue".to_owned(), "Cost".to_owned()],
    };

    let mut document = template.clone();
    document.series.push("Profit".to_owned());

    println!("template: {:?}", template);
    println!("document: {:?}", document);
}
```

Rust's `Clone` gives a deep copy for `String` and `Vec` fields. This is an ordinary prototype-like operation: copy reusable structure, then modify only the copy.

## When cloning is a pattern and when it is not

`Clone` should not be called Prototype merely because data is copied. It is a pattern when a template is explicitly the source of independently configured objects. A constructor with values is simpler if objects do not originate from a runtime prototype registry.

## Deep cloning

A nested prototype must copy each mutable owner:

```rust
#[derive(Clone, Debug)]
struct Series {
    name: String,
    values: Vec<f64>,
}

#[derive(Clone, Debug)]
struct Dashboard {
    title: String,
    series: Vec<Series>,
}

fn main() {
    let template = Dashboard {
        title: "Default".to_owned(),
        series: vec![Series { name: "Revenue".to_owned(), values: vec![10.0, 12.0] }],
    };

    let mut copy = template.clone();
    copy.series[0].values.push(15.0);

    println!("template = {:?}", template);
    println!("copy = {:?}", copy);
}
```

The clone creates separate `String`, `Vec`, `Series`, and nested value owners. Mutating the copy cannot change the template.

## Shared immutable structure

If all mutable state is held outside shared template data, `Arc` can avoid copying:

```rust
use std::sync::Arc;

#[derive(Debug)]
struct Theme {
    primary: String,
    font: String,
}

#[derive(Debug)]
struct Document {
    title: String,
    theme: Arc<Theme>,
}

fn main() {
    let theme = Arc::new(Theme { primary: "blue".to_owned(), font: "serif".to_owned() });
    let first = Document { title: "A".to_owned(), theme: theme.clone() };
    let second = Document { title: "B".to_owned(), theme };

    println!("{:?}", first);
    println!("{:?}", second);
}
```

The clones share immutable theme data. The document owners remain independent.

## Copy-on-write

`Cow<'a, str>` or `Arc::make_mut` can delay copies until mutation:

```rust
use std::borrow::Cow;

#[derive(Debug)]
struct Label<'a> {
    text: Cow<'a, str>,
}

fn main() {
    let template = Label { text: Cow::Borrowed("Quarterly") };
    let mut copy = Label { text: template.text.clone() };

    copy.text.to_mut().push_str(" Summary");

    println!("template = {:?}", template);
    println!("copy = {:?}", copy);
}
```

The copy may borrow the original's text until mutation. Copy-on-write is appropriate when many copies remain unchanged.

## Prototype registry

A registry can associate names with templates:

```rust
use std::collections::HashMap;

#[derive(Clone, Debug)]
struct ReportTemplate {
    title: String,
    columns: Vec<String>,
}

struct TemplateRegistry {
    templates: HashMap<String, ReportTemplate>,
}

impl TemplateRegistry {
    fn get(&self, name: &str) -> Option<ReportTemplate> {
        self.templates.get(name).cloned()
    }
}

fn main() {
    let mut templates = HashMap::new();
    templates.insert("sales".to_owned(), ReportTemplate {
        title: "Sales".to_owned(),
        columns: vec!["Region".to_owned(), "Amount".to_owned()],
    });

    let registry = TemplateRegistry { templates };
    let mut report = registry.get("sales").unwrap();
    report.columns.push("Tax".to_owned());

    println!("{:?}", report);
}
```

The registry owns templates. `get` returns an independent copy, preventing callers from modifying the registry by accident.

## Shared mutable state is a warning

If a prototype contains `Rc<RefCell<T>>` or `Arc<Mutex<T>>`, cloning is likely not an independent copy. It clones shared ownership, not state isolation.

```rust
use std::rc::Rc;
use std::cell::RefCell;

let template = Rc::new(RefCell::new(vec![1, 2, 3]));
let copy = template.clone();
copy.borrow_mut().push(4);

assert_eq!(template.borrow().len(), 4);
```

This may be correct for a shared document model, but it is not Prototype semantics for independent documents.

## Custom `Clone`

Custom cloning is appropriate for a resource or graph that cannot derive `Clone` correctly:

```rust
#[derive(Debug)]
struct Node {
    name: String,
}

impl Clone for Node {
    fn clone(&self) -> Self {
        Self { name: format!("copy-of-{}", self.name) }
    }
}
```

Custom clones should document whether they copy resource handles, reset runtime state, or preserve identifiers.

## Trade-offs

- Derive `Clone` gives ownership and isolation at copy cost.
- `Arc` reduces immutable data cost but changes mutability rules.
- Copy-on-write reduces allocation until mutation.
- A prototype registry couples names to templates and needs a missing-template policy.

## Java comparison

Java often implements Prototype with `clone()` or serialization-like copying. Rust's `Clone` is explicit and ownership-aware. It does not perform deep or shallow cloning automatically across arbitrary pointer types. The developer decides which graph is copied or shared.

## Common mistakes

- Calling `clone()` on `Rc` or `Arc` and assuming deep independence.
- Exposing registry templates as mutable references.
- Copying database resources instead of reconstructing them.
- Copying synchronization primitives or runtime handles.
- Using a prototype registry for only two literal constructors.

## Exercises

1. Build a nested chart template clone test.
2. Compare cloning and `Arc` for a read-only theme.
3. Implement copy-on-write for a document title.
4. Define prototype cloning for a server object with a database pool.
5. Add a missing-template error to a registry.

## Chapter summary

Prototype uses existing structure as a template for new objects. Rust makes copying explicit with `Clone`, `Cow`, `Rc`, `Arc`, and custom clone implementations. The key question is whether the result is independent state or shared state. If direct constructors express the variants clearly, they are preferable.

## Further reading

- Gang of Four Prototype pattern.
- Rust `Clone`, `Cow`, and `Arc` standard-library documentation.
- Ownership and shared ownership in Chapters 44 and 46.
