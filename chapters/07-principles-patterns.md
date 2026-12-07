# Chapter 7

# Principles into Patterns: When Structure Becomes a Solution

## Introduction

The first six chapters established the foundations of software design:

- Chapter 1 introduced software design as the process of making deliberate decisions about the structure and behaviour of a system.
- Chapter 2 examined coupling, cohesion, and separation of concerns.
- Chapter 3 explored encapsulation, abstraction, and information hiding.
- Chapter 4 compared composition and inheritance, including the role of traits and delegation in Rust.
- Chapter 5 introduced SOLID as a set of principles for reasoning about responsibilities, extension, substitution, interfaces, and dependencies.
- Chapter 6 examined interfaces, dependency inversion, and dependency injection.

These ideas are useful independently, but their real value becomes apparent when they are applied together.

Consider a system that needs to support several payment methods. Should it use an enum? A trait? A collection of implementations? A factory? A registry? Should payment processing be represented by a separate object at all?

There is no universally correct answer. The answer depends on the system's requirements, the kinds of changes it must accommodate, and the complexity introduced by each design.

This is where design patterns become relevant.

A design pattern is not a rule that must be followed. It is a named arrangement of responsibilities and relationships that has proven useful for a recurring design problem.

The purpose of this chapter is to develop the judgment required to recognize those problems. Before studying individual patterns, we need to understand what makes a pattern useful, when ordinary language features are sufficient, and why recognizing a pattern should come after understanding the problem.

## Learning objectives

By the end of this chapter, you should be able to:

- distinguish a design principle, an idiom, and a design pattern;
- explain how principles influence the structure of patterns;
- identify design pressure before choosing an abstraction;
- recognize when a pattern adds clarity and when it introduces unnecessary complexity;
- evaluate patterns in terms of change, invariants, ownership, and system boundaries;
- distinguish open and closed sets of types when choosing between enums and traits;
- use pattern names as a shared engineering vocabulary;
- follow a consistent method for studying and evaluating patterns.

## 1. Principles, idioms, and patterns

The terms *principle*, *idiom*, and *pattern* are closely related, but they describe different levels of design knowledge.

### 1.1 Design principles

A design principle is a broad guideline that helps us evaluate decisions.

It does not prescribe one particular implementation. Instead, it gives us a way to reason about whether a design is likely to remain understandable and maintainable.

Examples include:

- Keep responsibilities focused.
- Hide implementation details that should be allowed to change.
- Prefer explicit dependencies over hidden global state.
- Avoid unnecessary coupling.
- Make invalid states difficult to represent.
- Depend on stable abstractions when implementation details are likely to change.

Consider separation of concerns.

A report generator should not need to know how an email server authenticates, how a database stores records, or how a file system handles permissions. Those are separate concerns.

The principle tells us that these responsibilities should not be unnecessarily mixed. It does not tell us whether to use a trait, a generic parameter, a function, or a separate module.

That decision belongs to the implementation.

### 1.2 Language idioms

An idiom is a commonly used way of expressing a solution in a particular programming language.

Idioms are influenced by the language's type system, ownership model, syntax, and available abstractions.

For example, Rust provides several idiomatic mechanisms:

- `Option<T>` for values that may be absent;
- `Result<T, E>` for operations that may fail;
- enums for representing a fixed set of alternatives;
- traits for expressing shared behaviour;
- ownership and borrowing for controlling access to data;
- pattern matching for handling variants;
- newtypes for creating distinct domain types.

A private field with a constructor that validates its input is another useful Rust idiom:

```rust
pub struct Age(u8);

impl Age {
    pub fn new(value: u8) -> Result<Self, &'static str> {
        if value > 150 {
            return Err("age is outside the supported range");
        }

        Ok(Self(value))
    }

    pub fn value(&self) -> u8 {
        self.0
    }
}
```

The design principle is to preserve the validity of the domain object.

The Rust idiom is to use a private field and a constructor that controls how instances are created.

The implementation is relatively small, but it expresses an important design decision: callers cannot construct an `Age` containing an unsupported value through the public API.

### 1.3 Design patterns

A design pattern is a named arrangement of responsibilities, objects, or components that addresses a recurring problem.

Patterns describe relationships, not merely individual language features.

For example, the Strategy pattern separates an operation from the particular algorithm used to perform it. Different algorithms can be substituted behind a common interface.

The Observer pattern establishes a relationship in which interested subscribers receive notifications when a subject publishes an event.

The Adapter pattern allows two incompatible interfaces to work together by translating between them.

A pattern generally describes:

- the problem that creates the need for it;
- the responsibilities involved;
- the relationships between those responsibilities;
- the structure of a possible solution;
- the consequences and trade-offs of using that structure.

A pattern is therefore more than a class diagram or a collection of types.

### 1.4 Comparing the three

| Concept | Main question | Example |
|---|---|---|
| Principle | What makes a design desirable? | Separation of concerns |
| Idiom | How is something commonly expressed in this language? | `Result<T, E>` for fallible operations |
| Pattern | What recurring structure solves a particular problem? | Strategy |

These concepts influence one another.

A pattern may help implement several principles. An idiom may provide the simplest implementation of a pattern. A principle may tell us that a particular pattern is unnecessary.

They are not a strict hierarchy, and they should not be treated as interchangeable terms.

## 2. The relationship is not a hierarchy

It is tempting to imagine that every design starts with a principle, moves to a pattern, and finally becomes an idiomatic implementation.

Real engineering is less orderly.

Sometimes a language feature already solves the problem. Sometimes a pattern reveals that a responsibility is missing. Sometimes applying a principle exposes a design issue that requires no additional abstraction.

Consider encapsulation.

A private field and a public constructor can provide the encapsulation required by a type. There is no need to introduce a design pattern merely because the type has an invariant.

Now consider an application that supports multiple ways to calculate shipping costs.

If there are several interchangeable algorithms, a Strategy-like arrangement may be useful. But if the application has exactly two fixed shipping categories and the behaviour is simple, an enum and a `match` expression may be sufficient.

The important distinction is this:

**A principle helps us judge the design. A pattern helps us organize a recurring solution. An idiom helps us express that solution in the language.**

One does not automatically require the others.

## 3. Reading design pressure

Before choosing a pattern, identify the pressure that is making the current design difficult.

Design pressure is a condition that makes an existing structure costly to maintain, extend, test, or reason about.

Examples include:

- adding a new behaviour requires modifying several unrelated components;
- one component depends directly on a specific external service;
- a large conditional expression keeps growing;
- object construction requires many coordinated decisions;
- multiple components need to react to the same event;
- different implementations must be used interchangeably;
- a resource must be shared safely across multiple operations;
- an operation must be performed across a structured collection of objects.

These situations may suggest patterns, but the existence of a problem does not automatically justify one.

A useful investigation follows six steps.

### Step 1: Identify the unstable decision

Ask which part of the system is likely to change.

For example:

- Will payment algorithms change?
- Will the database implementation change?
- Will new document formats be added?
- Will new event handlers be registered?
- Will object construction become more complicated?

Do not assume that everything needs to be extensible. Identify the actual source of change.

### Step 2: Locate the responsibility

Determine which component currently owns the decision.

If a checkout component contains payment validation, payment selection, network communication, receipt generation, and logging, several responsibilities may have become entangled.

This connects directly to the discussions of cohesion and separation of concerns in Chapter 2.

### Step 3: Identify the boundary

Ask where the decision crosses a component boundary.

A dependency might cross:

- a module boundary;
- a function boundary;
- a trait boundary;
- a process boundary;
- a network boundary;
- a storage boundary.

The location of the boundary matters because different mechanisms are appropriate at different levels.

A private helper function may be enough for a small internal decision. A trait may be appropriate when independently implemented components need to share a behavioural contract.

### Step 4: Try the simplest ordinary mechanism

Before introducing a pattern, consider the language's existing features.

Could the problem be handled with:

- a function;
- an enum;
- a `match` expression;
- a private module;
- a generic type;
- a closure;
- a collection;
- a small struct?

These mechanisms are not inferior alternatives to patterns. They are often the correct solution.

### Step 5: Add structure when the relationships justify it

Introduce an abstraction when it provides a meaningful benefit.

That benefit might be:

- isolating a volatile implementation;
- allowing interchangeable algorithms;
- coordinating several independent responsibilities;
- protecting an invariant;
- separating construction from use;
- making a complex relationship easier to understand.

The abstraction should make the design clearer, not merely make the source code look more sophisticated.

### Step 6: Name the pattern after understanding the problem

Once the responsibilities and relationships are clear, determine whether they correspond to a recognized pattern.

This order matters.

If you start by deciding to use Strategy, you may force a simple operation into an unnecessary trait hierarchy.

If you first recognize that several algorithms must be interchangeable, Strategy becomes a useful description of the solution.

The pattern name should explain the structure that exists, not dictate a structure that has no reason to exist.

## 4. A worked example: interchangeable payment algorithms

Consider a checkout system that initially supports card payments.

A straightforward implementation might be:

```rust
struct CardProcessor;

impl CardProcessor {
    fn charge(
        &self,
        amount_cents: u64,
    ) -> Result<(), &'static str> {
        if amount_cents == 0 {
            return Err("zero charge");
        }

        Ok(())
    }
}

struct Checkout {
    processor: CardProcessor,
}

impl Checkout {
    fn pay(
        &self,
        amount_cents: u64,
    ) -> Result<(), &'static str> {
        self.processor.charge(amount_cents)
    }
}
```

This is a reasonable starting point.

There is one payment processor, one clear responsibility, and no demonstrated need for interchangeable implementations.

Introducing a trait immediately would create another abstraction without solving an existing problem.

Now suppose the application must support card, invoice, and wallet payments.

One possible approach is to introduce an enum:

```rust
enum PaymentMethod {
    Card,
    Invoice,
    Wallet,
}

fn charge(
    method: PaymentMethod,
    amount_cents: u64,
) -> Result<(), &'static str> {
    if amount_cents == 0 {
        return Err("zero charge");
    }

    match method {
        PaymentMethod::Card => {
            println!("Charging card");
        }
        PaymentMethod::Invoice => {
            println!("Creating invoice");
        }
        PaymentMethod::Wallet => {
            println!("Charging wallet");
        }
    }

    Ok(())
}
```

This is a useful design when the set of payment methods is known and controlled by the application.

However, the system may eventually need payment implementations supplied by independent modules or third-party integrations.

At that point, a shared behavioural interface may become more appropriate:

```rust
trait PaymentProcessor {
    fn charge(
        &self,
        amount_cents: u64,
    ) -> Result<(), &'static str>;
}

struct CardProcessor;

impl PaymentProcessor for CardProcessor {
    fn charge(
        &self,
        amount_cents: u64,
    ) -> Result<(), &'static str> {
        if amount_cents == 0 {
            return Err("zero charge");
        }

        println!("Charging card");
        Ok(())
    }
}

struct InvoiceProcessor;

impl PaymentProcessor for InvoiceProcessor {
    fn charge(
        &self,
        amount_cents: u64,
    ) -> Result<(), &'static str> {
        if amount_cents == 0 {
            return Err("zero charge");
        }

        println!("Creating invoice");
        Ok(())
    }
}

struct WalletProcessor;

impl PaymentProcessor for WalletProcessor {
    fn charge(
        &self,
        amount_cents: u64,
    ) -> Result<(), &'static str> {
        if amount_cents == 0 {
            return Err("zero charge");
        }

        println!("Charging wallet");
        Ok(())
    }
}
```

Now the checkout component can depend on the common behaviour:

```rust
struct Checkout<P> {
    processor: P,
}

impl<P: PaymentProcessor> Checkout<P> {
    fn new(processor: P) -> Self {
        Self { processor }
    }

    fn pay(
        &self,
        amount_cents: u64,
    ) -> Result<(), &'static str> {
        self.processor.charge(amount_cents)
    }
}
```

This arrangement resembles the Strategy pattern: the checkout operation is separated from the algorithm used to perform payment.

The important point is not that a trait was introduced. It is that the system now has a meaningful substitution boundary.

### 4.1 What changed?

The checkout component no longer needs to know how a particular payment method performs its operation.

Its responsibility is to coordinate checkout with the selected payment processor.

The implementation of payment behaviour belongs to the processor.

This connects several earlier ideas:

- **Cohesion:** payment-specific behaviour is grouped with its implementation.
- **Coupling:** checkout depends on a behavioural contract rather than one concrete processor.
- **Encapsulation:** each processor controls its own implementation details.
- **Open/Closed Principle:** new implementations can be introduced without rewriting the checkout policy, provided they satisfy the existing contract.
- **Dependency Inversion:** the higher-level checkout policy depends on an abstraction.
- **Composition:** a concrete processor is supplied when a checkout component is constructed.

One design decision can therefore express several principles at once.

### 4.2 When would this still be unnecessary?

If the application has only one processor and no realistic requirement for substitution, the trait may add little value.

A direct `CardProcessor` field could remain the better design.

Likewise, if the application has a small, fixed set of payment methods, an enum may be simpler and easier to understand.

The number of implementations alone does not determine the correct design. The important question is whether the implementations need to vary independently or be substituted at a boundary.

## 5. Choosing between enums and traits

This is one of the most important design decisions in Rust.

Both enums and traits can represent alternatives, but they represent different kinds of alternatives.

### 5.1 Closed sets: enums

An enum represents a known set of variants.

```rust
enum ExportFormat {
    Text,
    Json,
    Csv,
}
```

The compiler knows every possible variant.

Pattern matching makes those alternatives explicit:

```rust
fn format_name(format: ExportFormat) -> &'static str {
    match format {
        ExportFormat::Text => "text",
        ExportFormat::Json => "json",
        ExportFormat::Csv => "csv",
    }
}
```

An enum is particularly useful when:

- the alternatives are known in advance;
- the application controls the variants;
- each variant represents a meaningful domain alternative;
- exhaustive handling is desirable;
- behaviour can be implemented through methods or `match`.

Adding a new variant may require updating existing matches. This can be beneficial because the compiler helps identify every location that must consider the new alternative.

### 5.2 Open sets: traits

A trait describes behaviour that multiple types can implement.

```rust
trait Exporter {
    fn export(&self, rows: &[String]) -> String;
}
```

Independent implementations can satisfy the same contract.

```rust
struct TextExporter;

impl Exporter for TextExporter {
    fn export(&self, rows: &[String]) -> String {
        rows.join("\n")
    }
}

struct JsonExporter;

impl Exporter for JsonExporter {
    fn export(&self, rows: &[String]) -> String {
        format!(
            "[{}]",
            rows.iter()
                .map(|row| format!("\"{row}\""))
                .collect::<Vec<_>>()
                .join(",")
        )
    }
}
```

This JSON example is deliberately simplified. It does not correctly escape every possible string value; production JSON serialization should use a proper serialization library.

Traits are useful when:

- implementations may be supplied by different modules or crates;
- the set of implementations is not controlled by one enum;
- consumers need to work with different concrete types;
- behaviour is the important common property;
- runtime extensibility is required.

A trait does not automatically imply runtime polymorphism. Generic parameters can use traits while preserving static dispatch.

### 5.3 The central distinction

| Design question | Enum | Trait |
|---|---|---|
| Are the alternatives known and controlled? | Natural fit | Possible, but may be unnecessary |
| Can external code supply new implementations? | Not directly | Yes, subject to coherence and API constraints |
| Is exhaustive handling important? | Yes | Not generally |
| Is shared behaviour the main requirement? | Can be implemented with methods | Natural fit |
| Must different concrete types be stored together? | Variants can share one enum type | Trait objects can support this |
| Can the set of alternatives grow independently? | Requires changing the enum | Implementations can be added |

The distinction is often described as a choice between a closed set of alternatives and an open set of implementations.

This is not an absolute rule, but it is a useful starting point.

## 6. Pattern names as communication

A pattern name is valuable because it can communicate a whole arrangement of responsibilities with very few words.

Suppose an engineer says:

> We use an Adapter to connect the legacy storage interface to the new repository API.

That sentence communicates more than the presence of two structs. It suggests that one component translates between incompatible interfaces.

Similarly:

- **Strategy** suggests interchangeable algorithms behind a common boundary.
- **Observer** suggests a subject and interested subscribers receiving notifications.
- **Factory** suggests that object creation is separated from the code that consumes the resulting objects.
- **Decorator** suggests that additional behaviour is attached while preserving an underlying interface.
- **Composite** suggests that individual objects and groups can be treated through a common interface.
- **Visitor** suggests that operations are separated from a relatively stable set of data variants.

A name is useful only when the actual design contains the relationships implied by that name.

### 6.1 Names can become misleading

Consider a component named `PaymentFactory`.

If it simply constructs one concrete payment processor without making any meaningful construction decision, the name may exaggerate its responsibility.

Consider a component named `EventObserver`.

If it does not participate in a subscription or notification relationship, calling it an Observer adds confusion rather than clarity.

The same applies to the term Singleton.

A type is not meaningfully using the Singleton pattern merely because only one instance happens to be constructed in the current program.

The pattern traditionally concerns controlled instance creation and shared access to that instance. Those decisions have consequences for lifetime, global state, concurrency, and testing.

Pattern names should describe real design relationships, not serve as decorative labels.

### 6.2 A shared vocabulary, not a substitute for explanation

Pattern names make communication more efficient, but they do not eliminate the need to explain design decisions.

Saying "we used Strategy" does not explain:

- why multiple algorithms are needed;
- who selects the algorithm;
- whether implementations are selected at compile time or runtime;
- how dependencies are owned;
- how failures are handled;
- why an enum or a direct function would not be sufficient.

A good design discussion uses the pattern name as a starting point, then explains the actual responsibilities and trade-offs.

## 7. A pattern selection matrix

The following table can help identify patterns that may be relevant to a particular design pressure.

| Design pressure | Possible direction | What to investigate |
|---|---|---|
| An algorithm must be interchangeable | Strategy | Are the algorithms genuinely independent? |
| An interface does not match another interface | Adapter | What must be translated? |
| Object creation is complex or varies | Factory, Builder | Is construction itself a responsibility? |
| Additional behaviour must be layered around an operation | Decorator | Can the same interface be preserved? |
| Many components need notifications | Observer | Who owns subscriptions and delivery? |
| Requests must pass through several handlers | Chain of Responsibility | Can handlers decline or pass work onward? |
| A structure contains nested objects and groups | Composite | Should individual and grouped elements share operations? |
| Operations vary across a closed set of data variants | Enum methods, Visitor | Is the variant set stable? |
| An object must move through controlled states | State, Type State, enum | Which transitions are valid? |
| A resource is expensive to create or share | Pool, shared ownership | What are the lifetime and concurrency requirements? |

This matrix is a prompt, not a decision engine.

One problem may fit several patterns. For example, a system with interchangeable notification providers may use Strategy internally and Adapter to integrate an external notification API.

Patterns can cooperate, but combining them also increases the amount of structure that must be understood.

## 8. Complexity has a cost

Every abstraction spends part of a system's complexity budget.

A new pattern may introduce:

- additional types;
- more indirection;
- additional traits and implementations;
- ownership and lifetime decisions;
- more complex construction;
- more places to update when a responsibility changes;
- new terminology that maintainers must learn;
- more complicated tests and debugging.

These costs are not automatically bad.

They are justified when the structure provides a larger benefit.

For example, introducing a trait to isolate an unstable external API may be worthwhile even if it adds several types. It creates a boundary that allows the rest of the system to remain independent of the external implementation.

On the other hand, creating a factory, registry, provider, manager, and interface hierarchy to construct one simple object may be unnecessary.

The objective is not to minimize the number of types at all costs. It is to minimize unnecessary complexity while preserving the structure needed by the system.

### 8.1 Abstraction is not free

Consider a small command-line application that supports two output formats.

A direct enum may be enough:

```rust
enum OutputFormat {
    PlainText,
    Json,
}
```

A more elaborate design could introduce:

- an `OutputFormat` trait;
- separate exporter implementations;
- an exporter registry;
- a factory;
- a plugin loader;
- a configuration-driven discovery system.

Such a design may become useful if third-party plugins must be loaded at runtime.

But if the application only needs two fixed formats, that infrastructure creates costs without providing a meaningful benefit.

The same design can be appropriate in one system and excessive in another.

### 8.2 Do not confuse flexibility with maintainability

Flexibility means that a system can accommodate certain changes.

Maintainability means that people can understand, modify, test, and operate the system without unreasonable effort.

More extension points do not automatically make software more maintainable.

A design with ten layers of abstraction may technically support more variations than a direct implementation, but it may also make every ordinary change harder to follow.

The right amount of flexibility is determined by realistic requirements and expected change, not by the theoretical possibility that anything might change someday.

## 9. Ownership is part of pattern selection in Rust

Design patterns are often introduced through relationships between objects. In Rust, those relationships must also account for ownership and borrowing.

This makes the choice of a pattern more than a question of class structure.

Consider a notification service that needs access to a message sender.

The dependency could be:

- owned directly by the service;
- borrowed from a caller;
- shared through `Rc<T>` in a single-threaded application;
- shared through `Arc<T>` across threads;
- protected by synchronization when shared mutable access is necessary.

Each option expresses a different relationship.

For example:

```rust
struct NotificationService<S> {
    sender: S,
}
```

This service owns its sender.

A borrowed alternative could look like:

```rust
struct NotificationService<'a, S> {
    sender: &'a S,
}
```

This service borrows its sender, so the sender must outlive the service.

Neither arrangement is universally better. The correct choice depends on who owns the dependency and how long it must remain available.

This matters when implementing patterns such as:

- Strategy, where an algorithm may be owned or borrowed;
- Observer, where subscription lifetimes must be managed;
- Decorator, where one component wraps another;
- Composite, where parent-child relationships must be represented;
- Object Pool, where resources have controlled lifetimes;
- State, where transitions may replace or consume the current state.

Rust does not eliminate design trade-offs. It makes many of them explicit.

### 9.1 Prefer ownership that reflects responsibility

A useful question is:

**Which component should be responsible for the lifetime of this dependency?**

If a component cannot operate without a dependency and should control its lifetime, owning that dependency may be appropriate.

If the dependency belongs to a larger application context, borrowing or shared ownership may make more sense.

Avoid introducing `Rc`, `Arc`, `Mutex`, or `RefCell` merely to make ownership errors disappear. Each mechanism communicates a specific sharing or mutability requirement.

The ownership model should describe the actual relationship in the system.

## 10. How to evaluate a proposed pattern

Before accepting a pattern into a design, evaluate it from several perspectives.

### 10.1 Problem fit

- What exact problem does the pattern solve?
- Is that problem present now, or merely hypothetical?
- Does the pattern address the actual source of difficulty?

If the problem cannot be stated clearly, the pattern is probably premature.

### 10.2 Responsibility

- Which component owns each responsibility?
- Are responsibilities becoming more focused?
- Does the new abstraction have a coherent purpose?
- Are responsibilities being moved or merely hidden behind additional layers?

A pattern should improve the organization of responsibility, not disguise it.

### 10.3 Change

- Which kind of change becomes easier?
- Which parts of the system remain stable?
- Does a new implementation avoid modifying unrelated components?
- Does the design make other kinds of changes harder?

Every abstraction creates a boundary around some decisions. Make sure it protects decisions that actually need protection.

### 10.4 Type structure

- Is the set of alternatives closed or open?
- Is an enum sufficient?
- Is a trait needed?
- Is static dispatch enough?
- Is runtime polymorphism actually required?

Use the type system to represent the domain rather than forcing every problem into an object-oriented structure.

### 10.5 Ownership and lifetime

- Who owns the components?
- Are references valid for the required lifetime?
- Is shared ownership necessary?
- Is mutation shared or exclusive?
- Does the pattern introduce unnecessary synchronization?

A pattern that looks simple in a diagram may require significant ownership decisions in Rust.

### 10.6 Complexity

- How many new types are introduced?
- Does the design become easier to understand?
- Can a simpler function, enum, or struct solve the problem?
- Will future maintainers understand why the pattern exists?

The final question is particularly important.

A pattern should make the design's intent easier to communicate and preserve.

## 11. How this book studies a pattern

The remaining parts of this book examine individual patterns and the situations in which they become useful.

Each major pattern chapter will follow a consistent approach.

### 11.1 Start with a problem

The chapter begins with a realistic system or design that has become difficult to maintain.

The goal is to understand the pressure that creates the need for a different structure.

### 11.2 Identify the responsibilities

Before discussing a pattern, identify the components involved.

Determine what each component owns, what it knows, and how it communicates with other components.

### 11.3 Understand the traditional idea

Where useful, the chapter will explain the traditional object-oriented interpretation of the pattern.

This provides historical context and makes it easier to recognize the pattern in existing software, documentation, and codebases.

However, the traditional class-based implementation is not automatically the correct Rust implementation.

### 11.4 Develop the Rust implementation

The pattern will then be expressed using relevant Rust mechanisms, such as:

- structs and enums;
- traits and trait objects;
- generics;
- ownership and borrowing;
- closures;
- modules and visibility;
- standard-library types;
- concurrency primitives where necessary.

The implementation should reflect Rust's strengths rather than mechanically reproducing a Java or C++ class hierarchy.

### 11.5 Examine the trade-offs

A pattern is not complete without understanding its costs.

We will examine:

- coupling and cohesion;
- extensibility;
- ownership and lifetime implications;
- static and dynamic dispatch;
- error handling;
- testing;
- complexity;
- simpler alternatives.

Some chapters will conclude that a traditional pattern is unnecessary or that Rust offers a more direct mechanism.

That is a valid design conclusion.

## 12. Common mistakes when approaching design patterns

### Mistake 1: Starting with a pattern name

Choosing a pattern before identifying the problem encourages unnecessary abstraction.

**Better approach:** Describe the design pressure first, then determine whether a recognized pattern addresses it.

### Mistake 2: Treating every repeated operation as Strategy

Two functions performing similar work do not automatically require interchangeable strategy objects.

**Better approach:** Determine whether the algorithms must vary independently behind a common boundary.

### Mistake 3: Assuming every abstraction requires a trait

Rust has functions, enums, generics, closures, modules, and concrete types. Traits are only one abstraction mechanism.

**Better approach:** Use the smallest language mechanism that communicates the required relationship.

### Mistake 4: Reproducing class hierarchies mechanically

A class-based pattern may rely on inheritance or mutable object references that do not translate directly into Rust.

**Better approach:** Understand the pattern's responsibilities first, then use composition, traits, enums, ownership, or other appropriate Rust mechanisms.

### Mistake 5: Ignoring whether the type set is open or closed

Using a trait for a fixed set of internal alternatives can add unnecessary complexity. Using an enum for externally extensible implementations can make extension difficult.

**Better approach:** Decide whether new alternatives should be introduced by changing the central type definition or by implementing an existing contract.

### Mistake 6: Treating more abstraction as better design

Every extra type and layer increases the amount of structure that must be understood.

**Better approach:** Introduce abstraction when it protects a meaningful boundary or simplifies a recurring relationship.

### Mistake 7: Ignoring ownership

A pattern may introduce shared state, long-lived references, or nested components. These relationships have consequences in Rust.

**Better approach:** Decide who owns each component and how long it must live before settling on the final structure.

### Mistake 8: Using pattern names as documentation substitutes

Calling something a Factory, Observer, or Singleton does not explain its responsibilities.

**Better approach:** Document the problem, relationships, invariants, and trade-offs. Use the pattern name to summarize the arrangement.

## 13. Exercises

### Exercise 1: Principle, idiom, or pattern?

Classify each example and explain your reasoning.

1. Keeping database access separate from business rules.
2. Using `Result<T, E>` to represent a fallible operation.
3. Using interchangeable compression algorithms behind one interface.
4. Keeping a struct's fields private and validating construction.
5. Notifying multiple subscribers when an event occurs.
6. Translating one external API into an interface expected by the application.

Some examples involve more than one concept. Explain the distinction rather than forcing every example into only one category.

### Exercise 2: Identify design pressure

Consider an application with a `ReportService` that:

- fetches data from a database;
- calculates totals;
- formats the report;
- writes it to disk;
- sends it by email.

Identify the responsibilities involved.

Which parts are likely to change independently? What boundaries would you introduce, if any?

Do not name patterns immediately. First describe the problem.

### Exercise 3: Enum or trait?

An application supports temperature conversion between Celsius, Fahrenheit, and Kelvin.

Compare two designs:

- an enum containing the supported temperature units;
- a trait implemented by independent temperature-unit types.

Which design is more appropriate if the supported units are fixed? What changes if third-party code must define additional units?

Explain the trade-offs.

### Exercise 4: Evaluate an abstraction

A small command-line program has one `FileWriter` implementation.

Its author introduces:

- a `Writer` trait;
- a `WriterFactory`;
- a `WriterRegistry`;
- a `WriterManager`;
- a `WriterProvider`.

There is no plugin system or requirement for alternative writers.

Evaluate the design.

Which abstractions provide value? Which might be unnecessary? Under what future requirements could some of them become justified?

### Exercise 5: Pattern selection

A notification system must support email, SMS, and an in-application notification.

The system also needs to notify several independent components when a user changes their account settings.

Identify the possible design patterns involved.

Explain why the notification delivery mechanism and the distribution of account-change events are separate design problems.

### Exercise 6: Ownership analysis

A service depends on a configuration object that is shared with several other components.

Compare:

- owning the configuration;
- borrowing the configuration;
- using `Arc<Config>`.

What ownership relationship does each choice express? When would shared ownership be justified?

### Exercise 7: Refactor without a pattern

Choose a small project you have written.

Identify one place where the code is difficult to maintain.

Improve it using ordinary Rust features first: functions, structs, enums, modules, visibility, or ownership.

Then ask whether a recognized design pattern would improve the result further.

The objective is not to force a pattern into the project. It is to learn how to recognize when one is genuinely useful.

## 14. Chapter summary

Design principles, language idioms, and design patterns describe different aspects of software design.

- **Principles** provide broad guidelines for evaluating a design.
- **Idioms** describe common ways of expressing solutions in a particular language.
- **Patterns** describe recurring arrangements of responsibilities and relationships.

A pattern should emerge from an identifiable design problem.

The process is to locate the unstable decision, identify the responsibility that owns it, understand the boundary across which it operates, try the simplest available mechanism, and introduce additional structure only when the relationships justify it.

Rust provides several mechanisms for expressing these structures. Enums represent closed sets of alternatives. Traits express shared behaviour. Generics provide static abstraction, while trait objects support runtime polymorphism. Ownership and borrowing determine how components relate over time.

No single mechanism is universally correct.

The most maintainable solution is not necessarily the one with the most patterns, abstractions, or extension points. It is the one whose structure makes the system's responsibilities, invariants, and expected changes understandable.

**A pattern is a tool for solving a recurring problem, not a goal that software must achieve.**

## Further reading

1. *Design Patterns: Elements of Reusable Object-Oriented Software* — Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides. The foundational catalogue commonly known as the Gang of Four book.
2. *A Philosophy of Software Design* — John Ousterhout. A deeper discussion of complexity, modules, interfaces, and information hiding.
3. [The Rust Programming Language](https://doc.rust-lang.org/book/) — especially the chapters on structs, enums, pattern matching, traits, and ownership.
4. [The Rust Reference](https://doc.rust-lang.org/reference/) — the language's detailed reference for types, traits, visibility, and other language features.
5. [Rust Design Patterns](https://rust-unofficial.github.io/patterns/) — a community-maintained collection of Rust idioms and design patterns.
6. [On the Criteria To Be Used in Decomposing Systems into Modules](https://doi.org/10.1145/361598.361623) — David L. Parnas. A foundational paper on information hiding and modular decomposition.

## Closing Part One: Foundation

The foundation of software design is not a collection of pattern names to memorize.

It is the ability to recognize responsibilities, understand dependencies, preserve invariants, control complexity, and reason about change.

The principles introduced in this part provide the vocabulary and reasoning tools needed to make those decisions.

The next part moves from these foundations into **creational patterns**: the design of object construction, initialization, and the creation of complex structures.

We will examine when constructors and ordinary Rust types are enough, when builders and factories provide meaningful value, and how Rust's ownership model changes the way traditional creational patterns should be implemented.

The goal remains the same: understand the problem first, and choose the structure that solves it with the least unnecessary complexity.