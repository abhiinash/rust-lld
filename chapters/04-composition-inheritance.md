# Chapter 4

# Composition, Inheritance, and the Shape of a System

## Learning objectives

By the end of this chapter, you should be able to:

- distinguish code reuse from behavioural substitution;
- explain the difference between an *is-a* relationship and a *has-a* relationship;
- understand why inheritance can create fragile hierarchies;
- model capabilities using Rust traits;
- combine independent components through composition and delegation;
- distinguish ownership, borrowing, aggregation, and composition;
- understand static dispatch, dynamic dispatch, and trait objects;
- decide when to use traits, generics, enums, or ordinary concrete types;
- recognize when composition introduces unnecessary complexity.

## 1. The animal hierarchy and the bird that cannot fly

One of the most common introductions to object-oriented programming uses an animal hierarchy.

We begin with a general `Animal` class, create a `Bird` subclass, and then derive more specific types such as `Eagle`, `Penguin`, and `Sparrow`.

The intention is understandable: animals share certain properties and behaviours, so we put those shared elements into a common parent.

A simplified Java-style hierarchy might look like this:

```java
abstract class Animal {
    abstract void move();
}

abstract class Bird extends Animal {
    abstract void fly();
}

class Eagle extends Bird {
    void move() { fly(); }
    void fly() { System.out.println("Flying"); }
}

class Penguin extends Bird {
    void move() { swim(); }

    void fly() {
        throw new UnsupportedOperationException();
    }

    void swim() {
        System.out.println("Swimming");
    }
}
```

We have encountered a problem.

A penguin is certainly a bird, but it cannot fly. The hierarchy requires it to inherit a capability that does not make sense for that particular type.

We could remove `fly()` from `Bird`, introduce another class, or add more specialized subclasses. But the deeper problem is that we are trying to represent several independent capabilities through one classification hierarchy.

Animals can fly, swim, walk, crawl, or combine several of these behaviours. These capabilities do not necessarily form one clean inheritance tree.

### 1.1 Model capabilities instead of forcing a hierarchy

Rust allows us to describe behaviour through traits:

```rust
trait Movement {
    fn move_animal(&mut self);
}

struct Penguin;
struct Eagle;

impl Movement for Penguin {
    fn move_animal(&mut self) {
        println!("Swimming");
    }
}

impl Movement for Eagle {
    fn move_animal(&mut self) {
        println!("Flying");
    }
}

fn move_animal(animal: &mut impl Movement) {
    animal.move_animal();
}
```

Both types provide the capability required by `move_animal`, but neither needs to inherit a parent implementation.

We can also separate the capabilities:

```rust
trait Fly {
    fn fly(&self);
}

trait Swim {
    fn swim(&self);
}

struct Penguin;
struct Eagle;

impl Swim for Penguin {
    fn swim(&self) {
        println!("Penguin swims");
    }
}

impl Fly for Eagle {
    fn fly(&self) {
        println!("Eagle flies");
    }
}
```

Now the type implements only the capabilities it actually supports.

The important distinction is that the abstraction represents behaviour, not a taxonomic relationship.

This is one of the major differences between designing with traditional class inheritance and designing with Rust traits.

## 2. Inheritance: sharing behaviour through a hierarchy

Inheritance is a mechanism in which one class derives from another and receives some of its properties and behaviour.

Consider a simple example:

```java
class Vehicle {
    void start() {
        System.out.println("Vehicle started");
    }
}

class Car extends Vehicle {
    void drive() {
        System.out.println("Car is driving");
    }
}
```

`Car` inherits `start()` from `Vehicle` and defines its own `drive()` behaviour.

The relationship is commonly described as:

- A car is a vehicle.
- A vehicle can start.
- Therefore, a car can use the starting behaviour inherited from its parent.

Inheritance can provide two things:

1. **Implementation reuse:** A subclass receives existing implementation.
2. **Behavioural substitution:** A subclass can be used where the parent type is expected, subject to the contract of that parent.

These are related but distinct goals.

A design may need shared implementation without requiring substitutable types. It may also need substitutable implementations without requiring a shared implementation.

Combining both goals into one hierarchy can make the architecture unnecessarily rigid.

### 2.1 The fragile base object problem

Suppose a base class provides a method that several subclasses inherit.

Over time, the base class changes. Perhaps it introduces a new initialization step, changes the order of method calls, or assumes that a subclass overrides a particular method.

The subclasses may now behave differently even though their own code has not changed.

This is known as the fragile base class problem.

The underlying issue is that subclasses depend on assumptions about the internal behaviour of their parent.

For example, imagine a base class that performs an operation through an overridable hook:

```java
class ImportJob {
    void run() {
        validate();
        process();
        finish();
    }

    void validate() {
        System.out.println("Validating");
    }

    void process() {
        System.out.println("Processing");
    }

    void finish() {
        System.out.println("Finished");
    }
}
```

A subclass might override `process()` and accidentally violate an assumption made by `finish()`.

The parent and child are no longer independent units. The child depends on the parent's execution sequence and internal expectations.

Inheritance is not inherently bad, but the more behaviour a hierarchy shares implicitly, the more difficult it can become to change safely.

## 3. Composition: building behaviour from components

Composition takes a different approach.

Instead of deriving one type from another, we create a type that contains other components and coordinates their behaviour.

Consider a report generator.

It needs to know:

- what the report should contain;
- what title or policy applies;
- how the final report should be rendered.

These responsibilities can be represented by separate components.

```rust
trait ReportPolicy {
    fn title(&self) -> &str;
}

trait Renderer {
    fn render(&self, title: &str, rows: &[String]) -> String;
}

struct ReportGenerator<P, R> {
    policy: P,
    renderer: R,
}

impl<P: ReportPolicy, R: Renderer> ReportGenerator<P, R> {
    fn generate(&self, rows: &[String]) -> String {
        self.renderer.render(self.policy.title(), rows)
    }
}

struct MonthlyPolicy;

impl ReportPolicy for MonthlyPolicy {
    fn title(&self) -> &str {
        "Monthly Report"
    }
}

struct TextRenderer;

impl Renderer for TextRenderer {
    fn render(&self, title: &str, rows: &[String]) -> String {
        format!("{title}\n{}", rows.join("\n"))
    }
}

fn main() {
    let report = ReportGenerator {
        policy: MonthlyPolicy,
        renderer: TextRenderer,
    };

    let rows = vec![
        "January".to_string(),
        "February".to_string(),
    ];

    println!("{}", report.generate(&rows));
}
```

The `ReportGenerator` contains a policy and a renderer.

It does not need to know how the renderer produces text or how the policy chooses its title. It simply coordinates them.

We can introduce another policy or renderer without rewriting the generator's orchestration logic.

This is composition: a larger component is constructed from smaller components with distinct responsibilities.

### 3.1 Composition does not require traits

Suppose an HTTP client needs a retry policy.

```rust
#[derive(Debug, Clone, Copy)]
struct RetryPolicy {
    attempts: u32,
}

struct HttpClient {
    retry: RetryPolicy,
}

impl HttpClient {
    fn request(&self) {
        for attempt in 0..self.retry.attempts {
            println!("Attempt {attempt}");
        }
    }
}
```

The client contains a retry policy, but there is no reason to introduce a trait.

The retry policy is ordinary data. If the application only needs one representation with configurable values, a concrete type is sufficient.

A common mistake is assuming that every component must be abstracted behind a trait before it can participate in composition.

That is not true.

Composition describes how components are assembled. Traits describe shared behaviour or capabilities. They can be used together, but they are not the same concept.

## 4. Composition versus inheritance

The two approaches express different relationships.

<text_placeholder />

| Aspect | Inheritance | Composition |
|---|---|---|
| Relationship | Is-a | Has-a / uses-a |
| Structure | Parent-child hierarchy | Components assembled together |
| Implementation reuse | Inherited from parent | Delegated to contained components or shared functions |
| Behaviour changes | Often tied to hierarchy | Can be changed by replacing components |
| Coupling | Can depend on parent internals | Depends on component interfaces |
| Flexibility | Hierarchy can become rigid | Components can be combined in different ways |
| Main risk | Fragile hierarchies and inherited assumptions | Excessive indirection and unnecessary components |

Neither technique is universally superior.

Inheritance can be useful when the subtype relationship is genuine and the parent contract is stable.

Composition is useful when a type needs to combine independent responsibilities or when implementations should be replaceable without creating a hierarchy.

The design question should not be "Which technique is more modern?"

It should be:

**What relationship exists between these types, and what should be allowed to change independently?**

### 4.1 A practical example

Imagine a game character.

A traditional hierarchy might be:

```text
Character
├── Warrior
│   ├── FlyingWarrior
│   └── SwimmingWarrior
└── Mage
    ├── FlyingMage
    └── SwimmingMage
```

As new combinations appear, the hierarchy grows.

Instead, we can represent capabilities independently:

```rust
trait Attack {
    fn attack(&self);
}

trait Fly {
    fn fly(&self);
}

trait Swim {
    fn swim(&self);
}

struct Warrior;
struct Mage;

impl Attack for Warrior {
    fn attack(&self) {
        println!("Warrior attacks");
    }
}

impl Attack for Mage {
    fn attack(&self) {
        println!("Mage casts a spell");
    }
}

impl Swim for Warrior {
    fn swim(&self) {
        println!("Warrior swims");
    }
}
```

A character can implement several capabilities without needing a separate type for every combination.

This is not a claim that traits should be used for every small behaviour. It demonstrates that independent capabilities do not have to be encoded as a deep hierarchy.

## 5. Delegation: letting components perform their own work

Composition becomes particularly useful when one component delegates a responsibility to another.

Delegation means that an object or type forwards an operation to a component that knows how to perform it.

Consider a repository that stores records.

The repository coordinates persistence, but it does not need to implement the storage mechanism itself.

```rust
use std::collections::HashMap;

trait Storage {
    fn save(&mut self, key: &str, value: &str);
    fn load(&self, key: &str) -> Option<&str>;
}

struct MemoryStorage {
    data: HashMap<String, String>,
}

impl MemoryStorage {
    fn new() -> Self {
        Self {
            data: HashMap::new(),
        }
    }
}

impl Storage for MemoryStorage {
    fn save(&mut self, key: &str, value: &str) {
        self.data.insert(key.to_owned(), value.to_owned());
    }

    fn load(&self, key: &str) -> Option<&str> {
        self.data.get(key).map(String::as_str)
    }
}

struct Repository<S> {
    storage: S,
}

impl<S: Storage> Repository<S> {
    fn create(&mut self, key: &str, value: &str) {
        self.storage.save(key, value);
    }

    fn find(&self, key: &str) -> Option<&str> {
        self.storage.load(key)
    }
}

fn main() {
    let storage = MemoryStorage::new();

    let mut repository = Repository { storage };

    repository.create("customer-1", "Abhi");

    println!("{:?}", repository.find("customer-1"));
}
```

The repository delegates storage operations to its contained component.

The repository is responsible for coordinating the operation, while `MemoryStorage` is responsible for storing and retrieving data.

A database-backed implementation could provide the same `Storage` behaviour, although its interface would need to communicate asynchronous execution and possible database errors rather than pretending that remote I/O is an infallible in-memory lookup.

The important idea is that each component owns a meaningful responsibility.

### 5.1 Delegation is not the same as inheritance

With inheritance, a subclass can receive implementation from its parent.

With delegation, a component explicitly forwards work to another component.

The difference is visible in the code:

```rust
self.storage.save(key, value);
```

The repository knows that it has a storage component and explicitly calls it.

There is no hidden parent implementation.

This makes the relationship easier to inspect and replace.

## 6. Ownership, composition, and aggregation

The words composition and aggregation are also used to describe relationships between objects.

They are especially common in UML and object-oriented design.

Both describe a type that is associated with other components, but they differ in the strength of the ownership relationship.

### 6.1 Composition: the whole owns its parts

In a strong composition relationship, a containing object owns the components that make it up.

For example:

```rust
struct Engine {
    horsepower: u32,
}

struct Car {
    engine: Engine,
}
```

A `Car` owns its `Engine` value.

When the car is dropped, its owned engine value is dropped as part of the same ownership tree.

Rust's ownership model makes this relationship explicit.

### 6.2 Aggregation: components can exist independently

Aggregation describes a weaker relationship.

A car might refer to a mechanic who exists independently of that particular car.

```rust
struct Mechanic {
    name: String,
}

struct CarService<'a> {
    mechanic: &'a Mechanic,
}
```

`CarService` borrows a mechanic. It does not own the mechanic.

The mechanic can exist independently, and the service object cannot outlive the borrowed mechanic.

The lifetime annotation communicates this relationship to the compiler.

Another option is shared ownership:

```rust
use std::rc::Rc;

struct Mechanic {
    name: String,
}

struct CarService {
    mechanic: Rc<Mechanic>,
}
```

Now multiple owners can hold references to the same mechanic allocation.

`Rc` is appropriate for shared ownership in a single-threaded context. For shared ownership across threads, `Arc` is the corresponding reference-counted type, usually combined with appropriate synchronization when mutation is required.

### 6.3 Rust ownership is not identical to UML terminology

The examples illustrate useful relationships, but Rust does not have special language keywords for UML composition and aggregation.

The actual ownership relationship is determined by the type of field:

- A direct owned value represents ownership.
- A reference represents borrowing.
- `Box<T>` represents owned heap allocation.
- `Rc<T>` and `Arc<T>` represent shared ownership.
- Other pointer and handle types can represent different relationships.

Do not assume that every struct containing another struct represents a strong conceptual composition. The domain meaning still matters.

The language gives us tools to express ownership; the architecture decides what ownership should mean.

## 7. Traits: separating capabilities from implementation

In Rust, traits are one of the primary ways to describe behaviour shared by different types.

Consider:

```rust
trait Logging {
    fn name(&self) -> &str;

    fn log_start(&self) {
        println!("Starting {}", self.name());
    }
}

struct ImportJob;

impl Logging for ImportJob {
    fn name(&self) -> &str {
        "Import"
    }
}

fn main() {
    let job = ImportJob;
    job.log_start();
}
```

`ImportJob` implements the `Logging` trait.

It provides the required `name` method and receives the default implementation of `log_start`.

This shares behaviour without introducing a parent-child object hierarchy.

### 7.1 Default methods are not inheritance

A trait can provide default method implementations, but that does not make it a superclass.

A type implementing the trait does not become a child object of the trait.

The trait defines a contract, and the implementing type provides the required behaviour.

Default methods can be useful when a general implementation can be expressed using a smaller set of required methods.

However, they should not become elaborate hidden algorithms that rely on undocumented assumptions about the implementing type.

For example:

```rust
trait Export {
    fn header(&self) -> &str;

    fn export(&self, rows: &[String]) -> String {
        format!("{}\n{}", self.header(), rows.join("\n"))
    }
}
```

The default method is reasonable because it builds a general export operation from a small, clearly defined requirement.

A more complicated default method might require several hooks to be called in a specific order. Such a design can become difficult to understand and maintain.

## 8. Static dispatch and dynamic dispatch

Traits describe behaviour, but Rust provides different ways to call that behaviour.

The two important approaches are static dispatch and dynamic dispatch.

### 8.1 Static dispatch with generics

Consider:

```rust
trait Renderer {
    fn render(&self, input: &str) -> String;
}

struct HtmlRenderer;
struct TextRenderer;

impl Renderer for HtmlRenderer {
    fn render(&self, input: &str) -> String {
        format!("<p>{input}</p>")
    }
}

impl Renderer for TextRenderer {
    fn render(&self, input: &str) -> String {
        input.to_string()
    }
}

fn display<R: Renderer>(renderer: &R, input: &str) {
    println!("{}", renderer.render(input));
}
```

The function `display` is generic over `R`.

When the compiler sees calls using `HtmlRenderer` and `TextRenderer`, it can generate specialized versions of the function for those concrete types.

This is called monomorphization.

The call can be resolved at compile time, without requiring a runtime trait-object lookup.

Benefits include:

- opportunities for inlining;
- direct calls to concrete implementations;
- compile-time type checking;
- no required trait-object allocation.

The trade-off is that using many different concrete types can increase generated code size and compilation work.

Static dispatch is the natural choice when the implementation type is known at compile time.

### 8.2 Dynamic dispatch with trait objects

Sometimes the concrete implementation is not known until runtime.

For example, an application may load a renderer based on user configuration.

Rust supports this through trait objects:

```rust
fn display(renderer: &dyn Renderer, input: &str) {
    println!("{}", renderer.render(input));
}
```

A trait object such as `&dyn Renderer` provides access to a value through the behaviour described by the trait.

Conceptually, it carries:

- a pointer to the underlying concrete value;
- metadata that allows the appropriate trait method implementation to be called.

The method call uses dynamic dispatch, typically through a virtual method table (vtable).

We can store different implementations together:

```rust
fn main() {
    let html = HtmlRenderer;
    let text = TextRenderer;

    let renderers: Vec<&dyn Renderer> = vec![
        &html,
        &text,
    ];

    for renderer in renderers {
        println!("{}", renderer.render("Hello"));
    }
}
```

The vector can contain references to different concrete types because both implement `Renderer`.

This is something a `Vec<R>` with one concrete generic type cannot do directly.

### 8.3 Generic parameters versus trait objects

| Feature | Generics | Trait objects |
|---|---|---|
| Example | `T: Renderer` | `dyn Renderer` |
| Dispatch | Static | Dynamic |
| Concrete type | Known during compilation | May vary at runtime |
| Heterogeneous collection | Not directly in one `Vec<T>` | Supported through trait objects |
| Runtime indirection | Not required by the trait call itself | Required for dynamic dispatch |
| Code generation | May produce specialized versions | Shared implementation can serve multiple concrete types |

Neither is universally better.

Use generics when the concrete type is known and static dispatch is appropriate.

Use trait objects when different implementations need to be handled through one runtime interface.

There are also other ways to model runtime alternatives, particularly enums.

### 8.4 A note about object safety

Not every trait can be used directly as a trait object.

A trait must satisfy Rust's dyn-compatibility rules.

For example, a trait method that returns `Self` generally cannot be called through a trait object because the concrete return type is unknown at runtime.

Similarly, methods with generic type parameters are not generally available through a trait object.

When designing an interface intended for `dyn Trait`, check the language's dyn-compatibility requirements.

See the [Rust Reference: Trait Objects](https://doc.rust-lang.org/reference/types/trait-object.html).

## 9. Enums versus traits: two ways to represent alternatives

Suppose a report system supports three rendering modes:

- plain text;
- HTML;
- JSON.

There are at least two reasonable approaches.

An enum can represent a closed set of alternatives:

```rust
enum OutputFormat {
    Text,
    Html,
    Json,
}

fn render(format: OutputFormat, content: &str) -> String {
    match format {
        OutputFormat::Text => content.to_string(),
        OutputFormat::Html => format!("<p>{content}</p>"),
        OutputFormat::Json => format!("{{\"content\":\"{content}\"}}"),
    }
}
```

This is appropriate when the alternatives are known and controlled by the same application.

A trait is useful when implementations should be independently defined:

```rust
trait Renderer {
    fn render(&self, content: &str) -> String;
}
```

Different types can implement this capability without changing the trait's definition.

The distinction is important:

- Use an enum when you want to represent a known set of alternatives.
- Use a trait when you want to describe a capability that multiple types can implement.

An enum makes the alternatives explicit in one place. A trait makes implementations open to additional types.

Neither approach is automatically superior. Choose based on whether the set of alternatives is closed or intended to be extensible.

## 10. Composition versus parameterization

Not every configurable behaviour needs a separate trait or component.

Consider a retry policy:

```rust
#[derive(Debug, Clone, Copy)]
struct RetryPolicy {
    attempts: u32,
}

struct HttpClient {
    retry: RetryPolicy,
}
```

This is composition through a concrete policy value.

We could introduce a trait:

```rust
trait RetryStrategy {
    fn attempts(&self) -> u32;
}
```

But if there is only one simple policy and no meaningful need for interchangeable implementations, this may be unnecessary.

A trait introduces another abstraction boundary. That boundary should provide value.

A useful design principle is:

**Use data for configuration, traits for interchangeable behaviour, and composition to assemble components.**

These are guidelines rather than rigid rules. Some policies are naturally represented by types with behaviour, and some components are simple enough to remain concrete.

## 11. Java comparison: separating inheritance's responsibilities

Java inheritance can provide both polymorphism and implementation reuse.

For example, a subclass can extend a base class, inherit its fields and methods, and override selected behaviour.

Rust separates these responsibilities across different mechanisms:

| Requirement | Rust mechanism |
|---|---|
| Share behaviour | Traits and ordinary functions |
| Share default behaviour | Trait default methods |
| Combine components | Struct fields and composition |
| Select an implementation at compile time | Generics |
| Select an implementation at runtime | Trait objects |
| Represent a fixed set of alternatives | Enums |
| Reuse repeated code during compilation | Functions, modules, macros, and generic code |

This does not mean Rust has no form of polymorphism.

It has parametric polymorphism through generics and ad hoc polymorphism through traits. Trait objects provide runtime polymorphism.

The important difference is that Rust does not use class inheritance as the mechanism for defining subtype relationships and sharing implementation.

Do not translate every Java class hierarchy into a Rust trait hierarchy. First identify the actual relationship:

- Is one type genuinely substitutable for another?
- Are multiple types simply sharing a capability?
- Does one component contain another?
- Is the variation only configuration?
- Is the set of alternatives fixed?

The answer determines the appropriate Rust mechanism.

## 12. When to choose each approach

### Prefer composition when:

- a type needs several independent responsibilities;
- components should be replaceable independently;
- a system coordinates other components;
- ownership and lifetime relationships should be explicit;
- behaviour can be assembled without creating a hierarchy.

### Prefer traits when:

- different types provide the same meaningful capability;
- a caller should depend on behaviour rather than a concrete implementation;
- multiple implementations need to be interchangeable;
- generic code should work with several types.

### Prefer generics when:

- the implementation type is known at compile time;
- static dispatch is appropriate;
- the caller benefits from compile-time specialization.

### Prefer trait objects when:

- the concrete implementation is selected at runtime;
- different implementations must be stored or passed together;
- runtime flexibility is more important than static dispatch.

### Prefer enums when:

- the alternatives are known and limited;
- the set of variants should be explicit;
- exhaustive matching is useful.

### Prefer a concrete type when:

- there is only one meaningful implementation;
- no independent variation is expected;
- an abstraction would add indirection without reducing coupling.

The objective is not to use the largest number of design techniques. It is to choose the simplest mechanism that represents the actual relationship.

## 13. Common mistakes

### 13.1 Modelling every shared field through a trait

Two types might both contain an identifier and a name. That does not necessarily mean they need a common trait.

A trait should describe meaningful behaviour or a capability, not simply collect fields that happen to look similar.

### 13.2 Creating a trait for every component

An abstraction with only one implementation can still be useful, particularly at a boundary where the implementation is expected to change.

But creating traits mechanically can make a codebase harder to navigate.

Do not introduce a trait merely because Rust supports traits.

### 13.3 Assuming composition always means runtime indirection

A struct containing another struct does not automatically allocate memory on the heap or require dynamic dispatch.

This:

```rust
struct Car {
    engine: Engine,
}
```

stores the engine directly as part of the car's value.

Composition is a relationship, not a performance penalty.

### 13.4 Using default trait methods as a hidden framework

Default methods should represent behaviour that is genuinely common to implementations.

If a default method depends on many hooks, hidden execution order, or undocumented assumptions, it can reproduce the same fragility associated with inheritance.

### 13.5 Confusing shared ownership with ordinary references

`&T`, `Box<T>`, `Rc<T>`, and `Arc<T>` express different ownership relationships.

Choosing one simply because it makes a borrow-checker error disappear is not a sound design process.

Understand whether a component should be borrowed, uniquely owned, or shared.

### 13.6 Overusing generic wrappers

A generic wrapper should express a meaningful relationship between its components.

Wrapping a single type in another type merely to make a design look more abstract often adds complexity without improving the architecture.

## 14. Exercises

### Exercise 1 — Replace an inheritance hierarchy

Imagine a system with these types:

- `FlyingBird`
- `SwimmingBird`
- `WalkingBird`
- `FlyingSwimmingBird`

Design a Rust version using separate capability traits.

Explain why the resulting design is easier to extend when another capability is introduced.

### Exercise 2 — Build a repository

Create a `Storage` trait and a `Repository<S>` type.

Implement an in-memory storage backend.

Then explain how a different backend could implement the same capability without changing the repository's orchestration logic.

### Exercise 3 — Composition and ownership

Create a `Car` containing an `Engine`.

Then create a `CarService` that borrows a `Mechanic`.

Explain the ownership and lifetime relationships in each example.

### Exercise 4 — Static and dynamic dispatch

Create two types that implement the same `Renderer` trait.

Write one function that accepts a generic renderer and another that accepts `&dyn Renderer`.

Explain when each approach is useful.

### Exercise 5 — Enum or trait?

Design a notification system supporting email, SMS, and push notifications.

First model the alternatives using an enum. Then consider a trait-based approach.

Which design would you choose if the application supports only these three fixed options? What if third-party developers must be able to add new notification providers?

### Exercise 6 — Identify unnecessary abstraction

Find a component in a project where a trait has only one implementation.

Determine whether the trait protects a meaningful boundary or merely adds indirection.

Explain whether removing it would improve or weaken the design.

### Exercise 7 — The fragile base object

Imagine a base class with a `process()` method that calls three overridable methods in a particular sequence.

Create a design using composition or explicit functions instead.

Explain which assumptions are now visible and which dependencies have been reduced.

## Chapter summary

Inheritance combines behavioural substitution and implementation reuse through a parent-child hierarchy. This can be convenient, but it can also create fragile dependencies when subclasses rely on assumptions hidden inside their parents.

Composition builds larger systems by assembling components with distinct responsibilities. Delegation allows one component to forward work to another without inheriting its implementation.

Rust provides several mechanisms for expressing these relationships:

- Struct fields provide composition and ownership.
- Traits describe shared capabilities.
- Trait default methods provide reusable behaviour.
- Generics enable static dispatch.
- Trait objects enable dynamic dispatch.
- Enums represent a fixed set of alternatives.
- References and smart pointers express different ownership relationships.

The objective is not to eliminate every form of inheritance-like design or to replace every class with a trait. It is to separate concerns that should change independently and make the relationships between components explicit.

In Chapter 2, we studied coupling and cohesion. Chapter 3 showed how encapsulation and information hiding protect boundaries around individual types. This chapter examined how those types are assembled into larger systems.

The next chapter introduces SOLID principles, which provide a broader set of guidelines for evaluating responsibility, extension, substitution, interface design, and dependency direction.