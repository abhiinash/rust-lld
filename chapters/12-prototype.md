# Chapter 12

# Prototype: Reusing Structure Without Reusing State

## Learning objectives

By the end of this chapter, you should be able to:

- Explain the Prototype pattern and distinguish it from ordinary cloning.
- Understand how Rust's `Clone` trait interacts with ownership and nested data.
- Distinguish independent copies from shared ownership.
- Use `Rc`, `Arc`, and copy-on-write when sharing immutable structure is appropriate.
- Implement a prototype registry for reusable object templates.
- Design custom cloning behaviour for objects with specialized requirements.
- Recognize why some resources should be reconstructed rather than cloned.
- Decide when a direct constructor is preferable to a prototype.

## The problem: a configuration template that leaks edits

Imagine developing a drawing application that provides reusable chart templates.

A template contains:

- A title.
- Axis labels.
- A collection of data series.
- Colors and formatting settings.
- Optional annotations.

A user selects a template, creates a chart, and modifies it.

The application should preserve the original template. Changes made to one chart should not unexpectedly affect another chart created from the same template.

Consider this simple implementation:

```rust
#[derive(Clone, Debug)]
struct Chart {
    title: String,
    series: Vec<String>,
}

fn main() {
    let template = Chart {
        title: "Quarterly Summary".to_owned(),
        series: vec![
            "Revenue".to_owned(),
            "Cost".to_owned(),
        ],
    };

    let mut document = template.clone();
    document.series.push("Profit".to_owned());

    println!("template: {:?}", template);
    println!("document: {:?}", document);
}
```

The application creates a new chart by cloning the existing template.

The new chart starts with the same configuration, but its data can be modified independently.

This is the central idea behind Prototype:

**Use an existing object as a template for creating another object, then configure the new object independently.**

The interesting part is not simply copying data. It is deciding what should be copied, what should remain shared, and what should be reconstructed.

## 1. What is the Prototype pattern?

Prototype is a creational design pattern in which new objects are created by copying existing objects rather than constructing every instance from scratch.

A prototype is an existing object that serves as the starting point for another object.

This is useful when:

- Constructing an object requires many configuration decisions.
- Several objects share a common initial structure.
- The desired configuration already exists at runtime.
- Creating a new instance from a template is simpler than repeating its configuration.
- The application maintains a collection of reusable templates.

Consider a document editor with predefined templates:

- Technical report.
- Research paper.
- Invoice.
- Meeting notes.

Each template already contains formatting rules, section layouts, and default metadata.

Instead of repeating those settings whenever a user creates a document, the application can clone the selected template.

The resulting document can then be customized independently.

### Prototype versus constructor

A constructor creates an object from supplied values:

```rust
struct Report {
    title: String,
    sections: Vec<String>,
}

impl Report {
    fn new(title: String) -> Self {
        Self {
            title,
            sections: Vec::new(),
        }
    }
}
```

The caller provides the information needed to create a new report.

Prototype follows a different approach:

```rust
let report = template.clone();
```

The starting structure already exists.

The application copies that structure instead of rebuilding it through a series of constructor arguments.

This distinction matters when the desired configuration is selected dynamically or already exists as a complete object.

## 2. When cloning becomes a pattern

Rust provides the `Clone` trait, but not every call to `.clone()` represents the Prototype pattern.

Consider:

```rust
let name = String::from("Ada");
let copied_name = name.clone();
```

This is simply copying a value.

There is no explicit template, no reusable object configuration, and no construction decision based on an existing prototype.

Now consider a document editor:

```rust
let template = registry.get("technical-report")?;
let mut document = template.clone();

document.title = "Network Architecture".to_owned();
document.sections.push("System Design".to_owned());
```

Here, the existing document is deliberately used as the starting point for a new document.

The clone represents a creation operation.

That is the design intention behind Prototype.

The distinction is important because design patterns describe relationships and responsibilities, not merely language features.

A language feature can participate in a pattern without automatically making every use of that feature an implementation of the pattern.

## 3. Understanding `Clone` and ownership

Before implementing more complex prototypes, we need to understand what Rust actually does when a value is cloned.

The standard library provides the `Clone` trait:

```rust
pub trait Clone {
    fn clone(&self) -> Self;
}
```

The operation produces another value of the same type.

Unlike `Copy`, cloning is an explicit operation that may involve allocating memory, duplicating data, or incrementing a reference count.

For example:

```rust
let original = String::from("hello");
let copied = original.clone();
```

Both variables own separate `String` values.

Modifying one does not modify the other.

This is possible because cloning a `String` duplicates its owned string data.

The same general idea applies to `Vec<T>` when its elements implement `Clone`.

### `Clone` versus `Copy`

These traits have different purposes.

| `Copy` | `Clone` |
|---|---|
| Implicit duplication during copy operations | Explicit duplication through `.clone()` |
| Intended for inexpensive bitwise copies | May involve allocations or more complex work |
| Types implement it only when their representation permits it | Can be implemented for many kinds of owned data |
| Cannot define custom cloning behaviour | Can define custom cloning behaviour |

For example:

```rust
let first = 42_u32;
let second = first;

println!("{first}, {second}");
```

An integer such as `u32` implements `Copy`. Assigning it copies the value without invalidating the original.

A `String` does not implement `Copy` because it owns heap-allocated data.

```rust
let first = String::from("hello");
let second = first;

// `first` has been moved and cannot be used here.
```

To obtain two independently owned strings, use `.clone()`:

```rust
let first = String::from("hello");
let second = first.clone();

println!("{first}, {second}");
```

Prototype implementations commonly use `Clone` because their objects contain owned data that must be duplicated.

However, the exact cloning behaviour depends on the fields inside the object.

## 4. Deep cloning nested structures

A prototype is only useful for independent construction when its mutable state is copied appropriately.

Consider a dashboard containing several data series.

Each series has its own name and a collection of values.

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
        series: vec![
            Series {
                name: "Revenue".to_owned(),
                values: vec![10.0, 12.0],
            },
        ],
    };

    let mut copy = template.clone();

    copy.series[0].values.push(15.0);

    println!("template = {:?}", template);
    println!("copy = {:?}", copy);
}
```

The cloned dashboard contains independent owned values.

The following structures are duplicated:

- The dashboard title.
- The vector containing the series.
- Each series name.
- Each vector containing numerical values.

The original dashboard remains unchanged when the copied dashboard is modified.

This is often called a deep copy in application-level discussions: the owned data structure is recursively duplicated rather than merely sharing the same mutable storage.

However, it is important to be precise about Rust's terminology.

`Clone` does not universally promise a recursive deep copy of every resource reachable from a value.

It invokes the `Clone` implementation of each field. Those implementations determine what is duplicated and what is shared.

For `String` and `Vec`, cloning duplicates their owned contents. For `Arc`, cloning shares ownership.

The type determines the semantics.

## 5. Shared immutable structure

Sometimes independent copies of an entire object are unnecessary.

Consider a document editor in which many documents use the same visual theme.

A theme may contain:

- Primary color.
- Secondary color.
- Font family.
- Font size.
- Spacing rules.

If the theme is immutable, duplicating it for every document wastes memory.

Rust provides `Arc<T>` for shared ownership across threads.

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
    let theme = Arc::new(Theme {
        primary: "blue".to_owned(),
        font: "serif".to_owned(),
    });

    let first = Document {
        title: "First".to_owned(),
        theme: Arc::clone(&theme),
    };

    let second = Document {
        title: "Second".to_owned(),
        theme,
    };

    println!("{:?}", first);
    println!("{:?}", second);
}
```

Both documents refer to the same theme allocation.

The document titles remain independently owned, but the theme is shared.

The important distinction is:

- The documents are separate values.
- Their theme data is shared.
- Neither document can independently mutate the theme through an ordinary shared `Arc<Theme>` reference.

Cloning the `Arc` does not clone the underlying `Theme`. It creates another owning reference to the same allocation.

### Why `Arc`?

`Arc` stands for *Atomically Reference Counted*.

It allows multiple owners to share one allocation safely across threads, provided the contained type satisfies the necessary thread-safety requirements.

When an `Arc` is cloned, its reference count is incremented.

When an owning `Arc` is dropped, the count is decremented.

The contained value is dropped when the final strong owner disappears, assuming no other ownership mechanisms keep it alive.

For single-threaded shared ownership, Rust also provides `Rc<T>`.

| `Rc<T>` | `Arc<T>` |
|---|---|
| Single-threaded reference counting | Thread-safe reference counting |
| Non-atomic reference count | Atomic reference count |
| Usually lower overhead | More synchronization overhead |
| Cannot be transferred freely between threads | Can be shared across threads when `T: Send + Sync` |

Neither type automatically makes the contained value mutable.

For example, `Arc<Theme>` provides shared ownership of immutable data through ordinary references.

Shared ownership and shared mutation are separate design decisions.

## 6. Shared mutable state is not an independent prototype

A particularly important mistake occurs when a developer assumes that cloning a smart pointer creates an independent copy of the underlying object.

Consider:

```rust
use std::cell::RefCell;
use std::rc::Rc;

fn main() {
    let template = Rc::new(RefCell::new(vec![1, 2, 3]));

    let copy = Rc::clone(&template);

    copy.borrow_mut().push(4);

    assert_eq!(template.borrow().len(), 4);
}
```

The variable named `copy` does not contain an independent vector.

It contains another `Rc` pointing to the same allocation.

Both references share the same `RefCell<Vec<i32>>`.

Changing the vector through one reference changes what the other reference observes.

This may be correct when the application intentionally models shared state.

For example, multiple views in a graphical editor may refer to one shared document model.

But it is not the desired behaviour when the application intends to create independent documents from a template.

The difference is:

```text
Independent copies:

Template        Copy
   |              |
   v              v
Separate data   Separate data
```

```text
Shared ownership:

Reference A ----\
                 \
                  > Shared allocation
                 /
Reference B ----/
```

Cloning an `Rc` or `Arc` duplicates ownership, not the underlying object.

This distinction is essential when implementing Prototype in Rust.

## 7. Copy-on-write

Sometimes most copies remain unchanged.

Duplicating all the data immediately may be unnecessary.

Copy-on-write delays the actual copy until a modification is required.

Rust provides `Cow`, short for *Clone on Write*, in the standard library.

Consider a label that normally uses a borrowed string but may need to be modified later.

```rust
use std::borrow::Cow;

#[derive(Debug)]
struct Label<'a> {
    text: Cow<'a, str>,
}

fn main() {
    let template = Label {
        text: Cow::Borrowed("Quarterly"),
    };

    let mut copy = Label {
        text: template.text.clone(),
    };

    copy.text.to_mut().push_str(" Summary");

    println!("template = {:?}", template);
    println!("copy = {:?}", copy);
}
```

Initially, the copied label can share the borrowed string data.

When `to_mut()` is called, `Cow` ensures that the mutable value is owned.

If the value was borrowed, it clones the data into an owned representation before returning a mutable reference.

The original template remains unchanged.

### `Cow` versus `Arc::make_mut`

`Cow` is useful when data may be borrowed or owned.

For shared owned data, `Arc::make_mut` provides a related copy-on-write mechanism.

```rust
use std::sync::Arc;

fn main() {
    let template = Arc::new(vec![1, 2, 3]);

    let mut copy = Arc::clone(&template);

    Arc::make_mut(&mut copy).push(4);

    assert_eq!(&*template, &[1, 2, 3]);
    assert_eq!(&*copy, &[1, 2, 3, 4]);
}
```

Before mutation, both `Arc` values refer to the same allocation.

When `Arc::make_mut` is called while another strong reference exists, the contained value is cloned so that the mutable reference can be returned without changing the other owner's data.

If the `Arc` is already uniquely owned, the existing allocation can be mutated without cloning the contained value.

This is useful when:

- Many copies remain unchanged.
- Shared data is large.
- Modifications are relatively uncommon.
- Independent mutation is still required when it eventually happens.

Copy-on-write can reduce unnecessary allocations, but it introduces additional complexity and does not make every mutation inexpensive.

The actual cost depends on how much data must be cloned when separation becomes necessary.

## 8. Prototype registry

A more explicit implementation of the pattern uses a registry.

A prototype registry stores reusable templates and provides a way to retrieve copies by name or identifier.

Consider a reporting application with several report templates.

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
```

The registry can provide an independent copy:

```rust
impl TemplateRegistry {
    fn get(&self, name: &str) -> Option<ReportTemplate> {
        self.templates.get(name).cloned()
    }
}
```

The expression:

```rust
self.templates.get(name).cloned()
```

has two stages.

First, `HashMap::get` returns an optional reference to the stored template.

Then, `Option::cloned()` clones the contained value if it exists.

The registry keeps ownership of its original template.

The caller receives an independently owned `ReportTemplate`.

Usage:

```rust
fn main() {
    let mut templates = HashMap::new();

    templates.insert(
        "sales".to_owned(),
        ReportTemplate {
            title: "Sales".to_owned(),
            columns: vec![
                "Region".to_owned(),
                "Amount".to_owned(),
            ],
        },
    );

    let registry = TemplateRegistry { templates };

    let mut report = registry.get("sales").unwrap();

    report.columns.push("Tax".to_owned());

    println!("{:?}", report);
}
```

The caller can customize the returned report without changing the registry's stored template.

### Why use a registry?

A registry is useful when prototypes are selected dynamically.

For example:

- A user chooses a document template from a menu.
- A reporting service selects a template based on the requested report type.
- A game engine retrieves an entity template by identifier.
- A workflow engine starts from a predefined workflow configuration.

The application does not need to know the exact construction details of every template.

It only needs to request a copy of the selected prototype.

### Handling missing templates

The example returns `Option<ReportTemplate>`.

This is appropriate when a missing template is an expected possibility and the caller only needs to know whether it exists.

A more descriptive API may use a custom error:

```rust
#[derive(Debug, PartialEq, Eq)]
enum TemplateError {
    NotFound(String),
}

impl TemplateRegistry {
    fn create(&self, name: &str) -> Result<ReportTemplate, TemplateError> {
        self.templates
            .get(name)
            .cloned()
            .ok_or_else(|| TemplateError::NotFound(name.to_owned()))
    }
}
```

Now the caller receives information about why construction failed.

The registry owns the templates, while the caller owns the returned copies.

This creates a clear ownership boundary.

## 9. Custom `Clone`

Deriving `Clone` is convenient, but some objects need specialized cloning behaviour.

Consider an object with a unique identifier.

When creating a new independent object from a template, should the copy retain the original identifier?

Usually not.

If identifiers are intended to represent distinct objects, a clone should receive a new identifier.

Similarly, an object might contain:

- A cache that should be cleared.
- Runtime state that should be reset.
- A resource handle that should not be duplicated.
- A collection that should be copied.
- Configuration that should be preserved.

These decisions may require a custom implementation.

For example:

```rust
#[derive(Debug)]
struct Node {
    id: u64,
    name: String,
    cached_result: Option<String>,
}

impl Clone for Node {
    fn clone(&self) -> Self {
        Self {
            id: generate_new_id(),
            name: self.name.clone(),
            cached_result: None,
        }
    }
}
```

Here, cloning preserves the name, assigns a new identifier, and clears the cached result.

The `generate_new_id()` function is illustrative; a real implementation must use a proper identifier-generation strategy appropriate to the application.

The important point is that custom cloning can represent the semantics of creating a new logical object rather than mechanically duplicating every field.

### Clone semantics should be documented

When implementing `Clone` manually, explain what happens to:

- Identifiers.
- Runtime state.
- Cached values.
- Shared references.
- Resource handles.
- External connections.
- Synchronization primitives.

A caller should not have to guess whether `.clone()` creates an independent object or shares internal state.

There is another important consideration: the standard `Clone` trait is expected to behave consistently with the value's equality and ownership semantics. It should not unexpectedly perform unrelated external actions.

For example, cloning an object should not silently send a network request or charge a payment.

If creating a new object requires substantial fallible resource acquisition, an explicit method such as `duplicate()` or `instantiate()` returning `Result` may communicate the operation more accurately than `Clone`.

## 10. Cloning resource-owning objects

Not every object should be cloned.

Consider a database connection.

A connection may own:

- A network socket.
- Authentication state.
- Protocol state.
- Buffers.
- Transaction state.
- Internal synchronization primitives.

Copying its fields does not necessarily create another valid database connection.

A cloned socket handle, for example, may refer to the same underlying operating-system resource rather than a completely independent connection.

Similarly, copying a transaction's internal state does not automatically create a new valid transaction on the database server.

The right approach may be to reconstruct the resource.

For example:

```rust
struct DatabaseConfig {
    address: String,
    username: String,
}

struct DatabaseConnection {
    // Actual connection resource.
}

impl DatabaseConfig {
    fn connect(&self) -> Result<DatabaseConnection, String> {
        // Establish a new connection using the configuration.
        Ok(DatabaseConnection {})
    }
}
```

A template may store reusable configuration rather than a live connection.

Each new instance can then establish its own resource through an explicit operation.

This distinction is especially important in systems programming.

### What should be copied and what should be reconstructed?

| Value | Typical approach |
|---|---|
| Immutable configuration | Clone or share |
| Strings and owned collections | Clone when independent data is required |
| Large immutable data | Share through `Arc` |
| Mutable document state | Clone when independent editing is required |
| Database connection | Re-establish through configuration |
| Network session | Recreate according to protocol rules |
| Thread handle | Do not treat as an ordinary independent object |
| Cache | Preserve, share, or reset according to its semantics |
| Unique object identifier | Usually generate a new one for a new logical object |

These are design decisions, not automatic rules.

The correct behaviour depends on what the object represents and what independence means in the domain.

## 11. Prototype and object graphs

Real objects rarely exist in isolation.

A dashboard may contain charts, charts may contain series, and series may contain data points.

Together, these form an object graph.

Cloning a prototype means deciding how much of this graph should be duplicated.

Consider three possibilities.

**Independent graph**

Every owned mutable component is duplicated. Changes to the copy do not affect the original.

**Shared immutable graph**

Immutable components are shared, while mutable state remains independently owned.

**Partially shared mutable graph**

Some mutable components are deliberately shared, while others are copied.

The third design can be valid, but it requires particular care.

For example, a collaborative document editor may intentionally share one document model across multiple views. That is not independent Prototype behaviour; it is a shared-state design.

A chart template that creates independent charts has a different requirement.

The important question is not simply whether an object can be cloned.

It is:

**Which parts of the resulting object graph must remain independent, and which parts are allowed to be shared?**

Rust's ownership model makes these relationships explicit through values, references, and smart pointers.

That is useful because it forces the design to account for the lifecycle of shared and independent data.

## 12. Prototype versus Builder and Factory Method

These patterns all concern object creation, but they begin from different places.

**Factory Method**

A factory makes a decision about which concrete implementation to construct.

**Abstract Factory**

A factory coordinates the creation of a compatible family of related products.

**Builder**

A builder constructs one object through a sequence of configuration operations.

**Prototype**

An existing object provides the initial structure for a new object.

Consider a report-generation application.

- Factory Method could choose between a PDF report and a spreadsheet report.
- Abstract Factory could create a compatible family of report readers, writers, and validators.
- Builder could configure the title, columns, filters, and formatting of one report.
- Prototype could create a new report from an existing report template.

These patterns can work together.

For example, an application may use an Abstract Factory to obtain a report-template registry, then use Prototype to create a copy, and finally use Builder-like configuration operations to customize the resulting report.

The patterns describe different design responsibilities. They are not mutually exclusive.

## 13. Java comparison

In Java, Prototype is often implemented using a `clone()` method or a custom copying operation.

Java's traditional `Object.clone()` mechanism has historically been associated with shallow copying and additional complexity around cloning object graphs.

Rust approaches cloning through the explicit `Clone` trait.

The important difference is not simply that one language supports cloning and the other does not.

It is how the ownership model influences the result.

In Rust:

- `String::clone()` creates an independently owned string.
- `Vec<T>::clone()` clones its elements.
- `Rc::clone()` shares ownership of the same allocation.
- `Arc::clone()` shares ownership through atomic reference counting.
- Custom `Clone` implementations can define specialized behaviour.

Rust does not automatically make every clone a deep copy.

The developer must understand the semantics of the types inside the object.

This makes the copying and sharing decisions explicit parts of the design.

## 14. When Prototype is unnecessary

Prototype is useful when an existing object is a meaningful source for creating new instances.

It is not necessary for every object that implements `Clone`.

A direct constructor may be better when:

- The object has only a few fields.
- Its configuration is easy to provide directly.
- There are no reusable runtime templates.
- Cloning would duplicate unnecessary data.
- Resource acquisition must happen independently.
- A prototype registry would introduce more complexity than it removes.

Consider:

```rust
struct User {
    name: String,
    age: u8,
}
```

If a new user is simply created from a name and age, a constructor is clearer:

```rust
impl User {
    fn new(name: String, age: u8) -> Self {
        Self { name, age }
    }
}
```

There is no reason to create a prototype registry for ordinary user construction.

Likewise, if a system only has two fixed configurations, a direct constructor or enum may be easier to maintain.

Prototype is justified when the existing object itself carries meaningful reusable structure.

## 15. Common mistakes

### 1. Treating every `.clone()` as Prototype

Cloning is a language operation. Prototype is a design approach in which an existing object is deliberately used as a template for creating new objects.

### 2. Assuming `Clone` always means deep copying

Cloning a `String` duplicates its owned data. Cloning an `Arc` shares ownership of the same allocation.

The field types determine the behaviour.

### 3. Confusing shared ownership with independent state

Cloning an `Rc` or `Arc` does not automatically create a separate object.

If independent mutation is required, the data must be copied or separated through an appropriate copy-on-write strategy.

### 4. Exposing mutable registry templates

A registry should not accidentally allow callers to modify the original templates when they only requested a new instance.

Returning an independent copy is one way to preserve that boundary.

### 5. Cloning external resources blindly

A database connection, network session, or operating-system handle may not have meaningful independent clone semantics.

Reconstructing the resource may be safer.

### 6. Ignoring identifiers and runtime state

A copied object may need a new identifier and a reset cache.

A derived `Clone` implementation will not automatically understand those domain rules.

### 7. Using a prototype registry for trivial construction

A registry introduces lookup, missing-template behaviour, storage, and lifecycle concerns.

If a few constructors already express the available options clearly, use them.

## Exercises

1. **Nested chart:** Build a dashboard containing several series, each with a vector of values. Clone it and modify the copy. Verify that the original remains unchanged.

2. **Shared theme:** Create several documents that share an immutable theme through `Arc`. Explain which values are shared and which remain independent.

3. **Reference-counted mutation:** Create a prototype containing `Rc<RefCell<T>>`. Clone it and modify the shared value. Explain why this does not create an independent prototype.

4. **Copy-on-write:** Implement a document title using `Cow<str>`. Clone a document and modify its title. Verify that the original remains unchanged.

5. **Registry errors:** Extend the report-template registry with a custom error for missing templates. Write tests for both successful retrieval and missing names.

6. **Custom cloning:** Design a type with an identifier and cached data. Implement a custom duplication operation that creates a new identifier and resets the cache. Explain why this behaviour may be inappropriate for an ordinary derived `Clone`.

7. **Resource reconstruction:** Design a database configuration that can create multiple independent connections. Explain why cloning an active connection may not provide the desired semantics.

8. **Design review:** Imagine a game engine containing predefined enemy templates. Each enemy has health, movement configuration, and a runtime identifier. Design a prototype system that allows independent enemy instances to be created without sharing mutable runtime state.

## Chapter summary

Prototype uses an existing object as the starting point for creating another object.

Rust provides several mechanisms for implementing this idea:

- **`Clone`** explicitly duplicates a value according to its implementation.
- **`Rc` and `Arc`** allow multiple owners to share one allocation.
- **`Cow` and `Arc::make_mut`** support copy-on-write behaviour.
- **Custom cloning** allows a new object to preserve configuration while resetting or reconstructing selected state.
- **Prototype registries** store reusable templates and provide copies when requested.

The most important design decision is whether the resulting object should contain independent state or shared state.

A cloned `String` and a cloned `Arc` have very different ownership semantics. A cloned configuration and a reconstructed database connection have very different lifecycle implications.

Prototype is useful when reusable existing structure makes construction simpler. If a direct constructor expresses the requirements more clearly, it is the better design.

## Further reading

- *Design Patterns: Elements of Reusable Object-Oriented Software* — Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides (Prototype).
- [Rust standard library — `Clone`](https://doc.rust-lang.org/std/clone/trait.Clone.html).
- [Rust standard library — `Rc`](https://doc.rust-lang.org/std/rc/struct.Rc.html).
- [Rust standard library — `Arc`](https://doc.rust-lang.org/std/sync/struct.Arc.html).
- [Rust standard library — `Cow`](https://doc.rust-lang.org/std/borrow/enum.Cow.html).
- [Rust Book — Shared-State Concurrency](https://doc.rust-lang.org/book/ch16-03-shared-state.html).
- Ownership and shared ownership in Chapters 44 and 46.