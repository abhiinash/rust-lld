# Design Patterns in Rust

## From Object-Oriented Principles to Systems-Level Design

A complete curriculum and textbook manuscript in Rust.

### Reading progression

This book is intended for a reader who knows basic programming and is beginning to work with Rust and software architecture. Part I introduces the vocabulary of design pressure, responsibility, coupling, and abstraction. Parts II-IV examine the classic pattern families in increasing structural and behavioral complexity. Part V connects those ideas to modern application architecture. Part VI adds ownership, typing, concurrency, and API-design techniques that are specific to Rust. Part VII combines patterns in end-to-end projects.

Readers should already recognize variables, functions, structs, enums, traits, ownership, borrowing, and basic `Result`/`Option` handling. Rust concepts are explained where a design problem makes them necessary rather than repeated as a recurring language lesson.

### Java comparison policy

Java appears only where it is a useful historical or explanatory reference: to show the traditional structure of a pattern, the intent behind a feature not mirrored in Rust, or a class-based design pressure. Java is never used to make Rust imitate Java. Each comparison follows the design problem first, then the Java formulation, then the underlying principle, and finally an idiomatic Rust formulation with its gains and losses.

### Major projects

| Project | Reinforces |
|---|---|
| Parking lot | Domain modeling, state, strategy, repository, composition |
| Library | Builders, facades, repositories, unit of work, transactions |
| Vending machine | State machines, commands, type-state, error handling |
| Banking system | Invariants, value objects, unit of work, transactions, state |
| E-commerce orders | Workflow, mediator, observer/eventing, saga-like coordination |
| Notification service | Strategy, observer, pipelines, retries, bounded concurrency |
| Logging framework | Facade, handlers/decorators, plugin architecture, ownership |
| Plugin application | Dynamic dispatch, capability boundaries, configuration, lifecycle |
| Rate limiter | Proxy, strategy, atomics, concurrency, backpressure |
| Job scheduler | Commands, priority queues, actor-style coordination, cancellation |
| Connection pool | Resource lifecycle, proxy, atomics, synchronization, backpressure |
| In-memory cache | Proxy, flyweight/newtypes, expiry, synchronization, eviction |
| Message broker | Actor model, channels, event-driven architecture, bounded queues |

## Table of Contents

### Part I — Foundations of Software Design

1. [Software Design Is the Management of Change](chapters/01-software-design.md)
2. Coupling, Cohesion, and Separation of Concerns
3. Encapsulation, Abstraction, and Information Hiding
4. Composition, Inheritance, and the Shape of a System
5. SOLID: Responsibilities, Substitution, and Contracts
6. Interfaces, Dependency Inversion, and Dependency Injection
7. Principles into Patterns: When Structure Becomes a Solution

### Part II — Creational Patterns

8. Singleton: Shared State or Shared Resource?
9. Factory Method: Naming the Creation Decision
10. Abstract Factory: Coordinating a Family of Implementations
11. Builder: Constructing Complex, Valid Objects
12. Prototype: Reusing Structure Without Reusing State

### Part III — Structural Patterns

13. Adapter: Making Interfaces Collaborate
14. Bridge: Separating Abstraction from Implementation
15. Composite: One Operation Across a Part-Whole Hierarchy
16. Decorator: Adding Behavior Around a Core
17. Facade: Designing a Useful System Boundary
18. Flyweight: Sharing Structure Under Memory Pressure
19. Proxy: Controlling Access, Cost, or Distribution

### Part IV — Behavioral Patterns

20. Chain of Responsibility: Passing a Request Along
21. Command: Turning Requests into Values
22. Interpreter: Representing a Small Language
23. Iterator: Separating Traversal from Collection
24. Mediator: Making Collaboration Explicit
25. Memento: Capturing State as a Recoverable Snapshot
26. Observer: Distributing Change Without Tight Coordination
27. State: Letting Valid Transitions Govern Behavior
28. Strategy: Selecting a Rule Independently
29. Template Method: Defining a Sequence of Steps
30. Visitor: Adding Operations Without Reopening Models

### Part V — Modern Software Design

31. Dependency Injection in Rust
32. Event-Driven Architecture
33. Message Passing and Actor-Based Design
34. Plugin Architectures and Capability Boundaries
35. Middleware and Pipelines
36. Repository and Unit-of-Work Patterns
37. Domain-Driven Design Fundamentals
38. Hexagonal Architecture and Ports/Adapters
39. Layered Architecture and When it Helps
40. Functional Core, Imperative Shell
41. Error Handling as an Architectural Concern
42. Configuration and Extensible APIs
43. Designing Stable Public Interfaces

### Part VI — Advanced Rust Design

44. Ownership-Driven Architecture
45. Lifetimes and API Design
46. Shared Ownership and Interior Mutability
47. Smart Pointers as Architectural Choices
48. Trait Objects, Generics, and Dispatch
49. The Type-State Pattern
50. Newtypes and Domain-Specific Types
51. Phantom Types
52. Compile-Time-Validated Builder APIs
53. Generic Associated Types
54. Pinning and Self-Referential Constraints
55. Send, Sync, and Concurrency-Aware Components
56. Atomics, Synchronization, and Memory Ordering
57. Async Traits and Component Architecture
58. Cancellation and Resource Lifecycle
59. Backpressure and Bounded Communication
60. Extensibility Under Rust's Constraints

### Part VII — Putting Everything Together

61. Case Study: Parking Lot Management
62. Case Study: Library Management
63. Case Study: Vending Machine
64. Case Study: Banking Transactions
65. Case Study: E-Commerce Order Processing
66. Case Study: Notification Service
67. Case Study: Logging Framework
68. Case Study: Plugin-Based Application
69. Case Study: Rate Limiter
70. Case Study: Job Scheduler
71. Case Study: Connection Pool
72. Case Study: Cache and Message Broker
73. Final Project: Designing a System from Requirements

## Reader and deployment

The Markdown chapters are rendered by the Rust generator in `src/main.rs`.

```sh
cargo run
python3 -m http.server 4173 --directory dist
```

Open `http://127.0.0.1:4173/` locally. Deployments to GitHub Pages are defined in `.github/workflows/deploy-pages.yml`; complete setup steps are in `DEPLOYMENT.md`.

The repository deliberately ignores `target/` and `dist/`. GitHub Actions builds the static output and uploads `dist/` as the Pages artifact.

## Terminology used throughout

- **Component**: a unit with a responsibility and a boundary.
- **Dependency**: a component's need for behavior, data, or a resource owned by another component.
- **Invariant**: a condition that the system must keep true.
- **Pattern**: a reusable solution to a recurring design problem, not a mandatory architecture.
- **Protocol**: the behavioral and ownership expectations between components.
- **Stable API**: an interface whose meaning and guarantees can evolve without needlessly breaking callers.
- **Rust idiom**: the simpler, ownership-aware expression of a design intent in Rust, regardless of whether it has a GoF name.
