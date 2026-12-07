# Chapter 4

# Composition, Inheritance, and the Shape of a System

## Learning objectives

- distinguish code reuse from type substitution;
- compare composition, trait implementation, and inheritance;
- identify feature-bundle inheritance in code;
- choose delegation and aggregation deliberately;
- understand when Rust traits are substitution and when generics are implementation reuse.

## The animal hierarchy and the bird that cannot fly

Traditional inheritance examples begin with `Animal`, add `Bird`, and then discover penguins. The design pressure is not inheritance itself. It is the attempt to describe a whole classification from a collection of capabilities.

A Java-style hierarchy might look like:

```java
abstract class Bird {
    abstract void move();
}

class Penguin extends Bird {
    void move() { swim(); }
}
```

It solves a small object model, but later additions may produce a hierarchy shaped by all combinations of flying, swimming, and walking. Rust can model capabilities directly:

```rust
trait Movement {
    fn move(&mut self);
}

struct Penguin;
struct Eagle;

impl Movement for Penguin {
    fn move(&mut self) { println!("swims"); }
}

impl Movement for Eagle {
    fn move(&mut self) { println!("flies"); }
}

fn move_animal(animal: &mut impl Movement) {
    animal.move();
}
```

Each type implements the behavior it has. The abstraction is the behavior needed by a caller, not a superclass representing every possible animal.

## Composition has parts

A `ReportGenerator` can compose a renderer and a policy:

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
    fn title(&self) -> &str { "Monthly Report" }
}

struct TextRenderer;
impl Renderer for TextRenderer {
    fn render(&self, title: &str, rows: &[String]) -> String {
        format!("{title}\n{}", rows.join("\n"))
    }
}

fn main() {
    let report = ReportGenerator { policy: MonthlyPolicy, renderer: TextRenderer };
    println!("{}", report.generate(&["January".to_string()]));
}
```

The generator owns two components. It delegates. It can change implementations without changing report orchestration.

## Trait reuse versus implementation reuse

Traits allow types to provide a named capability. Default methods can share implementation:

```rust
trait Logging {
    fn name(&self) -> &str;

    fn log_start(&self) {
        println!("starting {}", self.name());
    }
}

struct ImportJob;
impl Logging for ImportJob {
    fn name(&self) -> &str { "import" }
}

fn main() {
    ImportJob.log_start();
}
```

This is not inheritance. `ImportJob` has no parent object in the runtime model. It implements behavior and gains a default method.

## Delegation and aggregation

Delegation means forwarding one component's operation to another:

```rust
trait Storage {
    fn save(&mut self, key: &str, value: &str);
}

struct MemoryStorage {
    data: std::collections::HashMap<String, String>,
}

impl Storage for MemoryStorage {
    fn save(&mut self, key: &str, value: &str) {
        self.data.insert(key.to_owned(), value.to_owned());
    }
}

struct Repository<S> {
    storage: S,
}

impl<S: Storage> Repository<S> {
    fn create(&mut self, key: &str, value: &str) {
        self.storage.save(key, value);
    }
}
```

The repository's responsibility is not storage itself. It coordinates domain operations and forwards persistence work. Aggregation should describe lifetime and ownership: the repository has a storage component, while the component might exist independently in another design.

## The fragile base object

Inheritance can let a subclass inherit a sequence of operations that include assumptions the subclass does not know. Rust traits avoid a runtime hierarchy, but default trait methods can recreate similar risks. A default method should contain a generally valid rule over small, clearly specified hooks.

```rust
trait Export {
    fn header(&self) -> &str;

    fn export(&self, rows: &[String]) -> String {
        format!("{}\n{}", self.header(), rows.join("\n"))
    }
}
```

If an implementation changes `header` and another implementation relies on surprising escaping, the default contract may need to be revised.

## Composition versus parameterization

Composition is often clearer than creating an object to store options:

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
            println!("attempt {attempt}");
        }
    }
}
```

Here, the retry policy is data that affects behavior. It does not need a trait because policy variants are already known and local.

## Java comparison: inheritance by necessity

Java inheritance historically provides both polymorphism and implementation reuse. In Rust, polymorphism is supplied by trait implementations and generics, while implementation reuse comes from functions, modules, default methods, macro systems, and composition. The common intent is substitutability; the mechanism should be selected independently.

Do not force Java's `is-a` hierarchy onto Rust. Use it only when one behavior can genuinely substitute for another through a stable interface.

## When inheritance-like abstraction is useful

- An algorithm needs multiple interchangeable implementations.
- Callers depend on behavior rather than representation.
- Several types share a contract and should be returned by one function.
- One component is explicitly substitutable for another.

## Common mistakes

- Modeling every shared field through a trait.
- Making a generic wrapper just to reduce repeated code.
- Using trait defaults to hide an elaborate algorithm.
- Assuming composition always means runtime indirection.
- Forgetting ownership when a component contains other components.

## Exercises

1. Replace an animal inheritance hierarchy with movement and feeding traits.
2. Build a `Repository<S>` that delegates to a storage trait.
3. Explain why a default trait method can be fragile.
4. Compare enum-based mode selection with trait-based implementation selection.
5. Build a report generator with policy and renderer components.

## Chapter summary

Inheritance combines substitution and implementation reuse. Rust separates those concerns: composition holds components and ownership, traits define substitutable behavior, and generics choose implementations at compile time or through trait objects. The right design describes the capability needed by a caller rather than imitating a class tree.
