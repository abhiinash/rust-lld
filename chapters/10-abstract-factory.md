# Chapter 10

# Abstract Factory: Coordinating a Family of Implementations

## Learning objectives

By the end of this chapter, you should be able to:

- Recognize when several related objects must be created as a compatible family.
- Explain why independently selecting related implementations can introduce architectural inconsistencies.
- Implement Abstract Factory using trait objects, associated types, and enums.
- Understand the differences between compile-time and runtime family selection.
- Use generic application components to preserve family relationships.
- Evaluate whether a group of objects genuinely belongs in one factory.
- Distinguish Abstract Factory from Factory Method and ordinary factory functions.

## The problem: individually valid products, incompatible combinations

Imagine developing a cross-platform desktop application.

The application supports multiple platforms, including Windows and Unix-like systems. Each platform provides its own interface components:

- Buttons
- Dialogs
- Menus
- Scrollbars

Initially, the application only needs buttons and dialogs.

You define common interfaces:

```rust
trait Button {
    fn render(&self);
}

trait Dialog {
    fn render(&self);
}
```

Then implement them for different platforms:

```rust
struct WindowsButton;

impl Button for WindowsButton {
    fn render(&self) {
        println!("Rendering Windows button");
    }
}

struct UnixButton;

impl Button for UnixButton {
    fn render(&self) {
        println!("Rendering Unix button");
    }
}

struct WindowsDialog;

impl Dialog for WindowsDialog {
    fn render(&self) {
        println!("Rendering Windows dialog");
    }
}

struct UnixDialog;

impl Dialog for UnixDialog {
    fn render(&self) {
        println!("Rendering Unix dialog");
    }
}
```

Every implementation satisfies its respective trait.

The problem appears when the application constructs them independently:

```rust
let button = WindowsButton;
let dialog = UnixDialog;
```

Both objects are individually valid. They implement the expected interfaces. Nothing in these types prevents the application from combining them.

However, the resulting interface mixes two platform families.

This might create visual inconsistencies, incompatible event handling, different lifecycle assumptions, or platform-specific behaviour that does not work together.

The issue is not that either object is incorrectly implemented.

The issue is that the application has lost control over the relationship between them.

A platform should determine the entire family of related components, rather than allowing every component to be selected independently.

This is the problem Abstract Factory addresses.

## 1. What is a product family?

A product family is a group of related objects that are designed to work together.

The relationship may be based on:

- A shared platform.
- A common protocol.
- A compatible file format.
- A particular database implementation.
- A shared authentication mechanism.
- A common resource lifecycle.

For example, consider a database application.

It might support two database backends:

| Product | PostgreSQL family | SQLite family |
|---|---|---|
| Connection | PostgreSQL connection | SQLite connection |
| Query builder | PostgreSQL query builder | SQLite query builder |
| Migration runner | PostgreSQL migration runner | SQLite migration runner |

These objects have different implementations, but each group belongs together.

A PostgreSQL connection should not accidentally be paired with a SQLite-specific query builder.

Similarly, an importer and exporter for a custom document format may need to share the same versioning rules and serialization conventions.

The defining property is compatibility.

Abstract Factory groups the creation of related products so that the application selects a family rather than independently selecting every implementation.

### The architectural invariant

The central invariant is:

**Products created by one factory must belong to the same compatible family.**

This is stronger than simply placing several constructor methods inside one struct.

A factory that creates a button, a database connection, and an unrelated logger is not automatically an Abstract Factory. The products must have a meaningful relationship.

The factory should represent a real compatibility boundary.

## 2. The trait-based Abstract Factory

The most direct Rust implementation uses a trait to represent the factory contract.

First, define the product interfaces:

```rust
trait Button {
    fn render(&self);
}

trait Dialog {
    fn render(&self);
}
```

The concrete implementations remain unchanged:

```rust
struct WindowsButton;

impl Button for WindowsButton {
    fn render(&self) {
        println!("Windows button");
    }
}

struct UnixButton;

impl Button for UnixButton {
    fn render(&self) {
        println!("Unix button");
    }
}

struct WindowsDialog;

impl Dialog for WindowsDialog {
    fn render(&self) {
        println!("Windows dialog");
    }
}

struct UnixDialog;

impl Dialog for UnixDialog {
    fn render(&self) {
        println!("Unix dialog");
    }
}
```

Now define the factory interface:

```rust
trait GuiFactory {
    fn button(&self) -> Box<dyn Button>;
    fn dialog(&self) -> Box<dyn Dialog>;
}
```

The factory exposes two creation operations.

A caller can request a button and a dialog without knowing which concrete implementations will be returned.

Next, implement the factory for each platform.

```rust
struct WindowsFactory;

impl GuiFactory for WindowsFactory {
    fn button(&self) -> Box<dyn Button> {
        Box::new(WindowsButton)
    }

    fn dialog(&self) -> Box<dyn Dialog> {
        Box::new(WindowsDialog)
    }
}
```

```rust
struct UnixFactory;

impl GuiFactory for UnixFactory {
    fn button(&self) -> Box<dyn Button> {
        Box::new(UnixButton)
    }

    fn dialog(&self) -> Box<dyn Dialog> {
        Box::new(UnixDialog)
    }
}
```

The application can now work with the factory abstraction:

```rust
fn draw_window(factory: &dyn GuiFactory) {
    let button = factory.button();
    let dialog = factory.dialog();

    button.render();
    dialog.render();
}
```

Usage:

```rust
fn main() {
    let factory = WindowsFactory;
    draw_window(&factory);
}
```

The application does not directly construct `WindowsButton` or `WindowsDialog`.

Instead, it requests the products from one factory.

The concrete factory determines which implementations are returned.

### Why this is useful

The application depends on two abstractions:

- `GuiFactory` defines how a family is created.
- `Button` and `Dialog` define how the products are used.

The concrete implementations remain behind those interfaces.

Adding another platform does not require changing `draw_window`. A new factory can implement the same creation contract.

This is particularly useful when an application needs to switch between families without changing the code that consumes them.

### An important limitation

There is a subtle distinction between grouping creation methods and enforcing compatibility.

The `GuiFactory` trait requires implementations to provide both a button and a dialog. However, Rust's type system does not verify that the returned products actually belong to the same platform.

For example, this implementation is technically valid:

```rust
struct IncorrectFactory;

impl GuiFactory for IncorrectFactory {
    fn button(&self) -> Box<dyn Button> {
        Box::new(WindowsButton)
    }

    fn dialog(&self) -> Box<dyn Dialog> {
        Box::new(UnixDialog)
    }
}
```

The compiler accepts it because both returned values satisfy their respective traits.

The compatibility guarantee is therefore a responsibility of the factory implementation and its tests, not a guarantee enforced by these return types.

This matters when the family relationship is a critical invariant.

Rust offers another mechanism that can express the relationship more strongly: associated types.

## 3. Associated types: connecting products to a factory

An associated type allows a trait to declare types that its implementations must provide.

Instead of returning trait objects, the factory can expose the concrete types associated with its family.

```rust
trait TypedGuiFactory {
    type Button: Button;
    type Dialog: Dialog;

    fn button(&self) -> Self::Button;
    fn dialog(&self) -> Self::Dialog;
}
```

The associated types describe which concrete products belong to the factory.

Implement the trait for the Windows factory:

```rust
impl TypedGuiFactory for WindowsFactory {
    type Button = WindowsButton;
    type Dialog = WindowsDialog;

    fn button(&self) -> Self::Button {
        WindowsButton
    }

    fn dialog(&self) -> Self::Dialog {
        WindowsDialog
    }
}
```

And for Unix:

```rust
impl TypedGuiFactory for UnixFactory {
    type Button = UnixButton;
    type Dialog = UnixDialog;

    fn button(&self) -> Self::Button {
        UnixButton
    }

    fn dialog(&self) -> Self::Dialog {
        UnixDialog
    }
}
```

Now the generic application can operate on the associated product types:

```rust
fn draw_typed<F: TypedGuiFactory>(factory: &F) {
    let button = factory.button();
    let dialog = factory.dialog();

    button.render();
    dialog.render();
}
```

Usage:

```rust
fn main() {
    draw_typed(&WindowsFactory);
    draw_typed(&UnixFactory);
}
```

The compiler knows which button and dialog types belong to each factory implementation.

### What associated types actually guarantee

For a particular factory implementation, its associated types are fixed.

For example:

```rust
impl TypedGuiFactory for WindowsFactory {
    type Button = WindowsButton;
    type Dialog = WindowsDialog;

    // ...
}
```

Generic code using `WindowsFactory` therefore works with `WindowsButton` and `WindowsDialog`.

This is stronger than returning unrelated trait objects because the concrete product types remain connected to the factory type.

However, associated types do not automatically prove semantic compatibility. A developer could still deliberately associate a Windows button with a Unix dialog if both implement the required traits.

The compiler enforces the declared type relationships, not the meaning of the names.

The architectural contract still matters.

### Why use associated types?

Associated types are useful when:

- The concrete product types should remain known at compile time.
- Generic application code needs to work with those exact types.
- Dynamic dispatch is unnecessary.
- Avoiding trait-object allocation is desirable.
- Different factory implementations expose different concrete product types.

They are particularly useful in library design, where the implementation should preserve strong relationships between types.

## 4. Generics and compile-time family selection

Associated types become more useful when the application itself is generic over the factory.

Consider:

```rust
struct Application<F: TypedGuiFactory> {
    factory: F,
}

impl<F: TypedGuiFactory> Application<F> {
    fn new(factory: F) -> Self {
        Self { factory }
    }

    fn draw(&self) {
        self.factory.button().render();
        self.factory.dialog().render();
    }
}
```

The application does not know which concrete factory it will receive.

However, once a particular factory type is supplied, the compiler knows its associated product types.

```rust
fn main() {
    let windows_app = Application::new(WindowsFactory);
    windows_app.draw();

    let unix_app = Application::new(UnixFactory);
    unix_app.draw();
}
```

These are two different concrete application types:

- `Application<WindowsFactory>`
- `Application<UnixFactory>`

Rust uses monomorphization to generate specialized code for the concrete generic types.

This is static dispatch.

The compiler can resolve the factory and product types without needing runtime trait-object dispatch.

### The trade-off

The generic design preserves concrete types, but it also means that one application value has one concrete factory type.

You cannot directly store both `Application<WindowsFactory>` and `Application<UnixFactory>` in a collection expecting a single identical type.

That is not a problem if the application selects its family at compile time.

It becomes a limitation when the family must be selected dynamically.

## 5. Runtime family selection with trait objects

Suppose the platform is selected through configuration.

The application might receive a setting such as:

```text
platform = unix
```

The family must then be selected at runtime.

A factory function can perform that selection:

```rust
#[derive(Clone, Copy)]
enum UiPlatform {
    Windows,
    Unix,
}

fn gui_factory(platform: UiPlatform) -> Box<dyn GuiFactory> {
    match platform {
        UiPlatform::Windows => Box::new(WindowsFactory),
        UiPlatform::Unix => Box::new(UnixFactory),
    }
}
```

The application can now receive a trait object:

```rust
fn main() {
    let factory = gui_factory(UiPlatform::Unix);
    draw_window(factory.as_ref());
}
```

The factory implementation is selected at runtime, but both products still come from that selected factory.

This is the important architectural difference from independently selecting a button and dialog.

The application selects one family and obtains its products through that family.

### Runtime versus compile-time selection

| Compile-time family | Runtime family |
|---|---|
| Uses generics and associated types | Commonly uses trait objects |
| Concrete factory type is known during compilation | Concrete factory can be selected during execution |
| Static dispatch | Dynamic dispatch |
| Preserves concrete product types | Products are commonly exposed through trait objects |
| Useful for fixed configurations and libraries | Useful for plugins, configuration, and runtime selection |

Neither approach is universally better.

The choice depends on whether the application needs runtime flexibility or compile-time type relationships.

## 6. Enum-based product families

Traits are not the only way to represent a family.

When the set of families is small and known in advance, an enum can represent the entire family directly.

```rust
enum PlatformWidget {
    Windows(WindowsButton, WindowsDialog),
    Unix(UnixButton, UnixDialog),
}
```

Each variant contains the products belonging to that family.

Now consider a rendering operation:

```rust
impl PlatformWidget {
    fn render(&self) {
        match self {
            PlatformWidget::Windows(button, dialog) => {
                button.render();
                dialog.render();
            }
            PlatformWidget::Unix(button, dialog) => {
                button.render();
                dialog.render();
            }
        }
    }
}
```

The enum makes it impossible to construct a `PlatformWidget` containing a Windows button and a Unix dialog through its declared variants.

The family is represented as one value.

### Why is this different from separate enums?

Imagine defining two independent enums:

```rust
enum ButtonKind {
    Windows(WindowsButton),
    Unix(UnixButton),
}

enum DialogKind {
    Windows(WindowsDialog),
    Unix(UnixDialog),
}
```

Now the application can still combine any button variant with any dialog variant.

The relationship between the two choices is lost.

By putting both products inside the same enum variant, the design preserves their relationship.

This is a useful example of using types to represent valid combinations rather than relying on runtime checks.

### When is an enum preferable?

Enums are particularly useful when:

- The number of families is small.
- The available variants are known in advance.
- The application should handle every family explicitly.
- Runtime extension through external implementations is unnecessary.
- Preventing invalid combinations is more important than open-ended extensibility.

The trade-off is that adding a new family requires modifying the enum and the code that matches on it.

This is often a good trade when the set of alternatives is intentionally closed.

## 7. Choosing between trait objects, associated types, and enums

All three approaches can express Abstract Factory, but they solve slightly different problems.

| Approach | Family selection | Product representation | Main strength |
|---|---|---|---|
| Trait-object factory | Runtime | Trait objects | Runtime substitution |
| Associated-type factory | Usually compile time | Concrete associated types | Strong type relationships |
| Enum family | Runtime variant selection | Concrete values inside variants | Closed set of valid combinations |

Consider the platform example:

**Trait-object factory**

Useful when platform implementations should be replaceable at runtime and the application should work through common product interfaces.

**Associated-type factory**

Useful when generic code should retain the exact product types associated with each factory.

**Enum family**

Useful when there are only a few known families and the application should represent each family as one value.

There is no reason to force every application into one of these designs.

Choose the representation that best expresses the actual constraints.

## 8. Generic family containers

An Abstract Factory can also be stored inside a generic application or service.

For example, a document-processing system might use a family of related components:

- A reader.
- A writer.
- A validator.

Each family implements the same set of product interfaces.

```rust
trait DocumentReader {
    fn read(&self, input: &str) -> Result<String, String>;
}

trait DocumentWriter {
    fn write(&self, document: &str) -> Result<String, String>;
}

trait DocumentValidator {
    fn validate(&self, document: &str) -> Result<(), String>;
}
```

Define a family factory:

```rust
trait DocumentFactory {
    type Reader: DocumentReader;
    type Writer: DocumentWriter;
    type Validator: DocumentValidator;

    fn reader(&self) -> Self::Reader;
    fn writer(&self) -> Self::Writer;
    fn validator(&self) -> Self::Validator;
}
```

A generic processor can depend on the factory contract:

```rust
struct DocumentProcessor<F: DocumentFactory> {
    factory: F,
}

impl<F: DocumentFactory> DocumentProcessor<F> {
    fn new(factory: F) -> Self {
        Self { factory }
    }

    fn process(&self, input: &str) -> Result<String, String> {
        let reader = self.factory.reader();
        let writer = self.factory.writer();
        let validator = self.factory.validator();

        let document = reader.read(input)?;
        validator.validate(&document)?;

        writer.write(&document)
    }
}
```

The processor does not need to know which document format is being used.

It only requires a factory that supplies all three capabilities.

A concrete implementation could provide a family for one document format, while another implementation provides a different family.

This is particularly useful when the application needs to support several complete implementations without duplicating its workflow.

### Do not create artificial families

The existence of multiple related-looking interfaces does not mean they must belong to one factory.

For example, an application might have a reader and a writer.

If the reader and writer are intentionally independent, there may be no reason to force them into a single family.

A factory should preserve a real compatibility relationship, not manufacture one.

## 9. Abstract Factory and resource ownership

Factory families can create more than lightweight values.

Consider a database family containing:

- A connection pool.
- A query builder.
- A migration runner.

These components may depend on the same database configuration, authentication mechanism, or connection lifecycle.

A factory can coordinate their construction.

However, the design must also consider ownership.

Suppose the connection pool is shared by the query builder and migration runner. Creating a new pool every time one product is requested would be wasteful and could create inconsistent resource lifecycles.

The factory may instead own shared configuration or shared resources and provide products that borrow or share them.

For example, an application might use `Arc` when several independently owned components need shared access to a resource.

```rust
use std::sync::Arc;

struct DatabasePool {
    address: String,
}

struct QueryService {
    pool: Arc<DatabasePool>,
}

struct MigrationService {
    pool: Arc<DatabasePool>,
}

struct DatabaseFactory {
    pool: Arc<DatabasePool>,
}

impl DatabaseFactory {
    fn new(address: String) -> Self {
        Self {
            pool: Arc::new(DatabasePool { address }),
        }
    }

    fn query_service(&self) -> QueryService {
        QueryService {
            pool: Arc::clone(&self.pool),
        }
    }

    fn migration_service(&self) -> MigrationService {
        MigrationService {
            pool: Arc::clone(&self.pool),
        }
    }
}
```

This example uses a placeholder pool rather than a real database connection pool.

The important point is the ownership relationship:

- The factory owns one shared pool.
- Each service receives another reference to that same pool.
- The pool remains alive while at least one owning `Arc` remains.
- The resource is not independently recreated for each product.

Abstract Factory does not prescribe how resources must be owned. Rust's ownership and borrowing rules still determine the lifecycle.

A factory should make those relationships easier to understand, not hide them.

## 10. Abstract Factory versus Factory Method

These patterns are related, but they solve different problems.

Factory Method focuses on deferring or centralizing a creation decision.

Abstract Factory focuses on creating a group of related products that must remain compatible.

Consider the difference:

**Factory Method**

An application needs one transport implementation. A factory decides whether to create an HTTP transport or a queue transport.

**Abstract Factory**

An application needs a complete database family: a connection, query builder, and migration runner that belong to the same database implementation.

The distinction is not the number of methods alone.

A factory with several methods is not automatically an Abstract Factory. Those methods must coordinate a meaningful family of related products.

| Factory Method | Abstract Factory |
|---|---|
| Focuses on a creation decision | Focuses on a compatible product family |
| Often creates one product | Creates several related products |
| Separates construction from use | Coordinates multiple creation operations |
| Can be a function or trait method in Rust | Often uses a factory trait, associated types, or an enum |

The two patterns can also work together.

An Abstract Factory may internally use Factory Methods to construct individual products.

## 11. Java comparison

The classic GoF Abstract Factory is commonly implemented using interfaces and concrete factory classes.

A typical Java design might define:

- An abstract factory interface.
- Several product interfaces.
- One concrete factory for each family.
- One implementation of every product interface for each family.

Rust can express the same design intent, but it offers additional choices.

| Traditional object-oriented design | Rust approach |
|---|---|
| Factory interface | Factory trait |
| Product interfaces | Product traits |
| Concrete factory classes | Structs implementing the factory trait |
| Virtual product creation | Trait-object methods |
| Concrete product relationships | Associated types |
| Closed family alternatives | Enums and pattern matching |

The important lesson is not to reproduce the class hierarchy mechanically.

Rust allows the family relationship to be expressed through its type system, generic constraints, ownership model, and enums.

Use those mechanisms when they make the design clearer or safer.

## 12. When Abstract Factory is unnecessary

Abstract Factory introduces another layer of abstraction. That layer should have a clear purpose.

It is probably unnecessary when:

- The application creates only one product.
- The products do not have a meaningful compatibility relationship.
- Different products can be selected independently without risk.
- Separate constructors are already clear.
- A small enum and `match` expression are sufficient.
- The factory only forwards calls to unrelated constructors.
- There is no actual need to substitute product families.

For example, imagine an application that creates a logger and a cache.

Both are dependencies, but that does not automatically make them one product family.

They may have completely independent configuration, implementations, and lifecycles.

Combining them into one factory merely because they are both dependencies would add coupling rather than reduce it.

The question should always be:

**What compatibility rule does this factory preserve?**

If there is no meaningful answer, the abstraction may not be necessary.

## 13. Common mistakes

### 1. Treating every collection of constructors as an Abstract Factory

A factory should coordinate products that belong together. Unrelated constructors do not become a family simply because they share a struct.

### 2. Selecting every product independently

Independent selection can produce incompatible combinations.

When compatibility matters, select one family and obtain its products through that family.

### 3. Assuming trait objects enforce family compatibility

A trait-object factory groups creation operations, but the compiler does not automatically verify that the returned implementations are semantically compatible.

Use associated types, enums, or additional tests where stronger guarantees are needed.

### 4. Using associated types when runtime flexibility is required

Associated types work well with generic code, but they are not a direct replacement for dynamically selected product families.

Choose trait objects when runtime substitution is an actual requirement.

### 5. Making a closed family unnecessarily extensible

If an application only supports a fixed set of families, an enum may be simpler than a hierarchy of traits and trait objects.

### 6. Creating a family that is too broad

A factory with too many unrelated products becomes difficult to implement and maintain.

Group products around a genuine compatibility boundary.

### 7. Ignoring shared resource lifecycles

Related products may need to share connections, configuration, or other resources.

The factory should not accidentally create independent resources when the application expects shared ownership.

## Exercises

1. **Database family:** Design an Abstract Factory for PostgreSQL and SQLite. Each family should create a connection, query builder, and migration runner. Explain why these products belong together.

2. **Associated types:** Modify the GUI example so that each factory exposes its concrete button and dialog types through associated types. Use a generic application to render them.

3. **Runtime selection:** Implement a function that selects a GUI factory from a `UiPlatform` enum. Explain why a trait object is useful in this case.

4. **Enum family:** Represent the Windows and Unix widget families using one enum. Show how the design prevents a Windows button from being paired with a Unix dialog.

5. **Compatibility tests:** Create a trait-object factory and write tests that verify each factory returns products from the expected family. Explain which guarantees come from the compiler and which depend on tests.

6. **Resource sharing:** Design a factory that creates two services sharing one resource through `Arc`. Explain when shared ownership is appropriate and when borrowing would be sufficient.

7. **Design review:** Consider an application with separate reader and writer components. Decide whether they should belong to one Abstract Factory. Explain what compatibility relationship would justify that decision.

8. **Pattern comparison:** Describe a situation where Factory Method is sufficient and another where Abstract Factory is more appropriate. Explain the design pressure in each case.

## Chapter summary

Abstract Factory solves the problem of coordinating related products that must remain compatible.

A factory represents a product family and provides the creation operations needed by the application.

Rust offers several ways to implement this design:

- **Trait-object factories** provide runtime substitution through common product interfaces.
- **Associated types** connect concrete product types to a factory implementation and work naturally with generics.
- **Enums** represent a closed set of product families and can prevent incompatible combinations through their variants.
- **Generic family containers** allow application code to work with a family without knowing its concrete implementation.

The most important distinction is between creating several objects and coordinating a family of compatible objects.

Abstract Factory is valuable when that relationship matters architecturally. It is unnecessary when separate constructors or a simple factory function already express the design clearly.

## Further reading

- *Design Patterns: Elements of Reusable Object-Oriented Software* — Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides (Abstract Factory).
- [The Rust Programming Language — Traits](https://doc.rust-lang.org/book/ch10-02-traits.html).
- [The Rust Programming Language — Trait Objects](https://doc.rust-lang.org/book/ch18-02-trait-objects.html).
- [The Rust Reference — Associated Items](https://doc.rust-lang.org/reference/items/associated-items.html).
- [The Rust Reference — Enumerations](https://doc.rust-lang.org/reference/items/enumerations.html).
- Factory Method in Chapter 9.