# Chapter 60

# Extensibility Under Rust's Constraints

## Learning objectives

By the end of this chapter, you should be able to:

- distinguish open and closed type families;
- choose between enums, generics, and trait objects;
- use Cargo features and workspace crates to organize optional functionality;
- design plugin interfaces around explicit capabilities;
- understand the risks of native in-process plugin boundaries;
- compare in-process and external-process extensibility;
- document semantic versioning and compatibility expectations;
- recognize when an abstraction creates more maintenance work than value.

## 1. The system with too many extension mechanisms

Imagine an application that supports several file formats.

Initially, it supports JSON and TOML. Later, someone adds YAML. Then a third-party developer asks to add a custom format. Another team wants to load format handlers dynamically.

The application gradually accumulates:

- an enum describing built-in formats;
- a trait for custom formats;
- a generic processing layer;
- Cargo features for optional implementations;
- a plugin registry;
- a dynamic library loader;
- configuration for enabling plugins;
- macros for registering implementations.

Adding one format now requires changes across configuration, documentation, testing, loading, and error handling.

The problem is not that any one of these mechanisms is inherently bad. The problem is that the architecture has accumulated extension mechanisms without a clear reason for each one.

Extensibility is useful when a system genuinely needs to accommodate future variation. But every extension point introduces a contract that someone must maintain.

A design should not be open merely because it is technically possible to make it open.

**The goal is to support the kinds of change the system actually expects, using the smallest reasonable extension mechanism.**

## 2. Open and closed type families

A fundamental design decision is whether the set of possible implementations is known and controlled by the application or whether new implementations must be introduced independently.

These are commonly described as closed and open type families.

### Closed type families

A closed type family has a finite set of known alternatives.

For example, a configuration system may support three formats:

```rust
enum Format {
    Json,
    Toml,
    Yaml,
}
```

The application knows every variant.

This makes exhaustive matching possible:

```rust
fn format_name(format: Format) -> &'static str {
    match format {
        Format::Json => "JSON",
        Format::Toml => "TOML",
        Format::Yaml => "YAML",
    }
}
```

If another variant is added, the compiler can identify matches that need updating.

This is valuable when:

- the application controls all implementations;
- the number of alternatives is reasonably small;
- adding a new alternative should require modifying the application;
- exhaustive handling is desirable.

### Open type families

An open type family allows implementations to be introduced without modifying the original set of alternatives.

For example, an application might allow users to supply their own file format handlers.

The application cannot enumerate every possible implementation at compile time.

Traits and trait objects are common ways to represent such extension points.

### The design trade-off

| Property | Closed family | Open family |
|---|---|---|
| Typical mechanism | Enum | Trait or protocol |
| Alternatives | Known in advance | Can be added independently |
| Exhaustive matching | Possible | Not generally possible |
| Adding an implementation | Usually modifies the application | Can happen outside the original implementation set |
| Complexity | Often lower | Requires extension contracts |
| Suitable for | Controlled alternatives | Independently supplied behavior |

Neither approach is universally superior.

The important question is whether implementations genuinely need to be open.

## 3. Choosing between enums, generics, and trait objects

Rust provides several mechanisms for expressing different kinds of variation.

They may appear similar at first, but they make different architectural promises.

### 3.1 Enums: controlled alternatives

Use an enum when the application owns the complete set of alternatives.

Consider a logging system with a few supported output destinations:

```rust
enum Output {
    Console,
    File,
    Remote,
}
```

The application can select behavior using pattern matching.

Enums are useful because:

- the set of variants is explicit;
- matching can be exhaustive;
- there is no need for a separate runtime implementation registry;
- the compiler can help identify incomplete handling.

However, adding a variant can affect existing code that matches the enum exhaustively.

For a public library, an enum may need to communicate whether additional variants can appear in future versions.

Rust provides the `#[non_exhaustive]` attribute for certain public enums and structs:

```rust
#[non_exhaustive]
pub enum Output {
    Console,
    File,
    Remote,
}
```

This tells downstream crates that they must account for the possibility of future variants, generally by including a wildcard match arm.

It provides flexibility for the library author, but it changes how consumers write matches. It is a deliberate API decision, not a decoration to add automatically.

### 3.2 Generics: compile-time variation

Generics allow an implementation to work with different types while keeping their concrete types known during compilation.

```rust
trait Serializer {
    fn serialize(&self, input: &str) -> Vec<u8>;
}

struct JsonSerializer;

impl Serializer for JsonSerializer {
    fn serialize(&self, input: &str) -> Vec<u8> {
        input.as_bytes().to_vec()
    }
}

struct Processor<S> {
    serializer: S,
}

impl<S: Serializer> Processor<S> {
    fn new(serializer: S) -> Self {
        Self { serializer }
    }

    fn process(&self, input: &str) -> Vec<u8> {
        self.serializer.serialize(input)
    }
}
```

The processor is parameterized by the serializer type.

A `Processor<JsonSerializer>` has a concrete serializer type known at compile time.

Generics are useful when:

- the implementation is selected during construction or compilation;
- static dispatch is desirable;
- the application does not require runtime replacement;
- different concrete types should be accepted through one interface.

The compiler can generate specialized code for different concrete type combinations. This is commonly called monomorphization.

However, extensive generic composition can increase compilation work and produce larger binaries. It can also make public APIs harder to understand when many type parameters and bounds are exposed.

Generics are not automatically the fastest or simplest option in every design. Their value comes from expressing compile-time relationships clearly.

### 3.3 Trait objects: runtime variation

Sometimes the implementation must be selected at runtime.

A trait object provides dynamic dispatch:

```rust
trait Serializer {
    fn serialize(&self, input: &str) -> Vec<u8>;
}

struct Processor {
    serializer: Box<dyn Serializer>,
}

impl Processor {
    fn new(serializer: Box<dyn Serializer>) -> Self {
        Self { serializer }
    }

    fn process(&self, input: &str) -> Vec<u8> {
        self.serializer.serialize(input)
    }
}
```

The concrete serializer is not represented in the `Processor` type.

Instead, the processor stores a trait object and invokes the implementation through dynamic dispatch.

This is useful when:

- the implementation is selected from configuration;
- a registry chooses an implementation at runtime;
- multiple implementations need to be stored in one collection;
- the concrete implementation should be hidden from the consumer.

Trait objects have constraints. A trait used as `dyn Trait` must be dyn-compatible, and the object generally requires an ownership or borrowing strategy such as `Box`, `Arc`, or a reference.

Dynamic dispatch also has runtime indirection and may reduce opportunities for inlining. These costs are often small compared with I/O or complex processing, but should be understood rather than ignored.

### Comparing the three

| Requirement | Suitable mechanism |
|---|---|
| Known, finite alternatives | Enum |
| Compile-time implementation selection | Generic parameter |
| Runtime implementation selection | Trait object |
| Third-party implementations through a stable external contract | Protocol or carefully designed plugin boundary |

Do not choose trait objects merely because a trait exists. A trait can be used with generics without requiring dynamic dispatch.

## 4. Cargo features and optional functionality

Extensibility does not always require runtime plugins.

Sometimes an application simply needs optional capabilities selected at build time.

Cargo features allow packages to conditionally compile functionality.

For example:

```toml
[features]
default = ["json"]
json = []
toml = []
yaml = []
```

A user can enable a feature when building:

```sh
cargo build --features "json,toml"
```

The code can use conditional compilation:

```rust
#[cfg(feature = "json")]
mod json;

#[cfg(feature = "toml")]
mod toml;

#[cfg(feature = "yaml")]
mod yaml;
```

This is useful for:

- optional integrations;
- reducing unnecessary dependencies;
- platform-specific implementations;
- optional serialization formats;
- controlling build-time capabilities.

### Features are not runtime plugins

Cargo features select code at compile time. They do not allow a running application to load a new implementation dynamically.

This distinction is important.

A feature-enabled YAML implementation is compiled into the application. A runtime plugin is introduced through a separate loading or communication mechanism.

### Feature combinations create a testing problem

Suppose a package has five independent boolean features.

The total number of possible combinations is:

\[
2^5 = 32
\]

With ten independent features:

\[
2^{10} = 1024
\]

Not every combination necessarily needs a dedicated test, but the number of possible configurations grows quickly.

Features can also interact in unexpected ways.

For example:

- feature A requires feature B;
- feature C conflicts with feature D;
- enabling a feature changes available public APIs;
- a feature activates an optional dependency that changes behavior.

Cargo supports feature dependencies and conditional compilation, but the architecture still needs a clear policy for valid combinations.

A good feature design should:

- prefer additive capabilities;
- avoid unrelated behavior changes;
- document defaults;
- document optional dependencies;
- test important feature combinations;
- avoid creating many mutually exclusive feature switches when runtime configuration would be more appropriate.

A feature should represent a meaningful build-time capability, not every possible application setting.

## 5. Workspace crates as extension boundaries

A Cargo workspace can separate functionality into multiple crates.

For example:

```text
application/
├── Cargo.toml
├── crates/
│   ├── core/
│   ├── format-json/
│   ├── format-toml/
│   └── cli/
└── src/
    └── main.rs
```

The `core` crate can define the common domain types and interfaces. Format crates can implement the supported behavior independently.

This organization provides several advantages:

- clearer dependency boundaries;
- separate compilation units;
- independent tests;
- easier reuse;
- the ability to exclude optional implementations from some applications.

However, workspace separation alone does not create a runtime plugin system.

The crates are still part of the build dependency graph. The application must compile and link the implementations it uses.

Use workspace crates when independent source organization and dependency boundaries are useful. Do not split every module into its own crate merely to make the architecture appear modular.

## 6. Designing plugin capabilities

A plugin architecture introduces an additional question:

**What exactly is a plugin allowed to do?**

A weak plugin interface often exposes too much of the application's internal state.

For example, giving a plugin unrestricted access to the entire application object can make future changes difficult:

```rust
trait Plugin {
    fn execute(&self, application: &mut Application);
}
```

Every plugin can now depend on the internal structure of `Application`.

Changing that structure may break all plugins.

A more controlled interface exposes only the capabilities the plugin needs.

For example:

```rust
trait Storage {
    fn read(&self, key: &str) -> Result<Option<Vec<u8>>, StorageError>;
    fn write(&self, key: &str, value: &[u8]) -> Result<(), StorageError>;
}

trait Logger {
    fn log(&self, message: &str);
}

struct PluginContext<'a> {
    storage: &'a dyn Storage,
    logger: &'a dyn Logger,
}

trait Plugin {
    fn name(&self) -> &'static str;

    fn initialize(
        &mut self,
        context: &PluginContext<'_>,
    ) -> Result<(), PluginError>;
}
```

The plugin receives access to storage and logging through explicit interfaces.

It does not automatically gain access to every internal component.

This is a capability-oriented design.

The interface makes the plugin's authority visible:

- it can read and write through the storage capability;
- it can emit messages through the logger capability;
- it cannot directly modify unrelated application internals through the context.

This improves testability and reduces accidental coupling.

### Capability design principles

A good plugin interface should define:

1. **Identity:** how the plugin identifies itself.
2. **Capabilities:** which operations it may perform.
3. **Lifecycle:** how it is initialized, activated, stopped, and released.
4. **Errors:** which failures can be returned and how they are handled.
5. **Compatibility:** which interface versions the host supports.
6. **Limits:** what resources and operations the plugin is allowed to consume.

A plugin interface is a contract, not merely a trait definition.

### A trait does not create isolation

The previous example uses Rust trait objects, but the plugin still runs inside the same process.

A plugin with access to the process can potentially affect other components through memory corruption, resource exhaustion, panics, or other process-level failures.

Capability-oriented APIs help constrain intended behavior, but they are not a security sandbox.

This distinction becomes critical when plugins are supplied by untrusted third parties.

## 7. Native in-process plugins and ABI boundaries

A common idea is to compile a plugin as a dynamic library and load it into a running application.

This can provide runtime extensibility, but it introduces a difficult compatibility boundary.

Rust does not promise a stable general-purpose ABI for arbitrary Rust types across independently compiled dynamic libraries.

That means a plugin interface should not casually expose:

- Rust trait objects;
- Rust enums;
- generic Rust types;
- standard-library containers;
- compiler-dependent type layouts;
- assumptions about Rust symbol naming or vtable layout.

Two independently compiled Rust components may not agree on the binary representation or calling conventions of these types across compiler versions.

### The role of `extern "C"`

Rust supports foreign calling conventions, including the C ABI.

A carefully designed boundary can use:

- `extern "C"` functions;
- `#[repr(C)]` data structures;
- explicitly defined integer and pointer representations;
- versioned function tables;
- documented ownership and allocation rules.

For example, a simplified interface might look like:

```rust
use std::ffi::c_void;

#[repr(C)]
pub struct PluginApi {
    pub abi_version: u32,
    pub context: *mut c_void,
    pub process: unsafe extern "C" fn(
        context: *mut c_void,
        input: *const u8,
        input_len: usize,
    ) -> i32,
}
```

This illustrates the shape of a C-compatible function table, not a complete safe plugin ABI.

A real interface must additionally define:

- whether pointers may be null;
- who owns input and output buffers;
- how memory is allocated and released;
- whether functions may be called concurrently;
- how errors are represented;
- how the plugin is shut down;
- how version negotiation works;
- what happens if the plugin panics or violates its contract.

The use of `extern "C"` and `#[repr(C)]` does not automatically make an interface safe.

Every unsafe operation must satisfy its documented safety requirements. A plugin boundary should be treated as a carefully specified systems interface.

### When native plugins make sense

Native in-process plugins may be reasonable when:

- the host controls the plugin ecosystem;
- performance or shared-memory access is important;
- the ABI can be deliberately maintained;
- the deployment environment is controlled;
- plugin code is trusted or separately sandboxed.

They are not the default solution for every extensibility requirement.

## 8. External-process plugins

An alternative is to run plugins as separate processes and communicate through a protocol.

```text
+-----------------------+
| Main application      |
|                       |
| Plugin manager        |
+-----------+-----------+
            |
       IPC protocol
            |
            v
+-----------------------+
| External plugin       |
|                       |
| Independent process   |
+-----------------------+
```

Communication might use:

- standard input and output;
- Unix domain sockets;
- TCP;
- HTTP;
- a message broker;
- another explicitly defined IPC mechanism.

The plugin can be written in Rust or another language. The two sides communicate through serialized messages rather than sharing Rust types directly.

### Advantages

**Process isolation**

A plugin crash does not automatically crash the host process.

**Language independence**

The plugin can be implemented in a different programming language.

**Explicit protocol**

The host and plugin communicate through defined messages and versioned contracts.

**Independent deployment**

The plugin can often be updated separately from the host, provided protocol compatibility is preserved.

**Resource management**

The host can apply operating-system-level process controls and resource limits where supported.

### Costs

**Communication overhead**

Serialization and IPC introduce additional work.

**Failure handling**

The plugin process may terminate, become unresponsive, or disconnect.

**Protocol versioning**

The host and plugin need a compatibility policy.

**Operational complexity**

The application must start, monitor, restart, and stop external processes.

**Security still matters**

A separate process is not automatically secure. Permissions, authentication, resource limits, input validation, and operating-system isolation still matter.

A process boundary provides stronger isolation than an in-process trait object, but it does not eliminate the need for security engineering.

### Choosing the boundary

| Requirement | Better starting point |
|---|---|
| Internal implementations compiled together | Traits or generics |
| Small, fixed set of implementations | Enum |
| Optional build-time capability | Cargo feature |
| Independently maintained source components | Workspace crates |
| Trusted runtime extensions with controlled ABI | Native plugin boundary |
| Untrusted or independently deployed extensions | External process and protocol |

The architecture should choose the boundary according to the actual compatibility and isolation requirements.

## 9. Semantic versioning and compatibility

An extension point is a promise to consumers.

Once other components depend on a public interface, changing it can break those consumers.

Semantic Versioning provides a common convention for communicating compatibility through version numbers.

A version has three main components:

\[
\text{MAJOR.MINOR.PATCH}
\]

- **Major:** incompatible API changes.
- **Minor:** backward-compatible functionality additions.
- **Patch:** backward-compatible bug fixes.

For example, moving a public type or removing a public function can break downstream code.

Adding a new public function is generally compatible, but even apparently small changes can have edge cases.

Rust's Cargo documentation provides detailed compatibility guidance, including cases involving public enums, structs, traits, feature flags, and the minimum supported Rust version.

### Public traits are particularly sensitive

Suppose a library exposes:

```rust
pub trait Storage {
    fn read(&self, key: &str) -> Result<Vec<u8>, StorageError>;
}
```

External crates may implement this trait.

Adding a new required method can break those implementations because they must now provide the method.

This is one reason public trait design requires care.

Possible strategies include:

- providing default method implementations where meaningful;
- introducing a separate extension trait;
- using versioned interfaces;
- keeping implementation details private;
- designing capability-specific traits instead of one enormous trait.

A default method is not automatically safe in every case. It must have sensible semantics for existing implementations.

### Avoid exposing unnecessary details

A public API should reveal what consumers need, not every internal implementation detail.

For example, consider a public struct:

```rust
pub struct Client {
    pub endpoint: String,
    pub timeout_ms: u64,
}
```

External users can construct it directly and depend on its public fields.

Adding a new private field later can become a breaking change if users were previously constructing the struct with a literal.

A constructor-based API gives the library more room:

```rust
pub struct Client {
    endpoint: String,
    timeout_ms: u64,
}

impl Client {
    pub fn new(endpoint: String) -> Self {
        Self {
            endpoint,
            timeout_ms: 5_000,
        }
    }
}
```

The fields are private, so the library can change internal representation without requiring callers to construct the struct directly.

This is one example of designing for controlled evolution.

## 10. The maintainability budget

Every extension mechanism has costs.

A plugin architecture, for example, may require:

- interface documentation;
- compatibility checks;
- plugin discovery;
- lifecycle management;
- error handling;
- testing across versions;
- security review;
- resource management;
- monitoring;
- upgrade and migration procedures.

A Cargo feature system may require:

- feature documentation;
- configuration testing;
- dependency management;
- CI coverage across important combinations;
- handling interactions between optional capabilities.

A generic abstraction may require:

- complex trait bounds;
- additional type parameters;
- more complicated error messages;
- longer compile times;
- increased public API complexity.

These costs form a maintainability budget.

A design should spend that budget only when the expected benefit is real.

### The cost of premature extensibility

Consider an application that supports two fixed output formats.

A simple enum might be sufficient:

```rust
enum OutputFormat {
    Json,
    Toml,
}
```

But the developer creates:

- a plugin manager;
- a runtime registry;
- a dynamic library loader;
- a capability system;
- a plugin manifest format;
- a compatibility negotiation protocol.

The application now has a large subsystem dedicated to a requirement that did not exist.

The architecture has become more difficult to maintain without solving a real problem.

A useful principle is:

**Do not introduce an extension boundary merely because a future extension is imaginable. Introduce it when independent variation is an actual requirement or a well-supported expectation.**

## 11. A practical extension decision process

Before choosing an extension mechanism, answer these questions.

### Question 1: Who controls the implementations?

If the application owns all implementations, a closed enum or internal trait may be enough.

If independent teams or third parties provide implementations, an open interface may be necessary.

### Question 2: When is the implementation selected?

- At compile time: consider generics or Cargo features.
- At application startup: consider configuration and trait objects.
- During execution: consider a runtime registry or plugin protocol.

### Question 3: Does the implementation need process isolation?

If plugin code is trusted and performance is critical, an in-process interface may be reasonable.

If plugins are untrusted or independently deployed, consider a separate process.

### Question 4: What must remain compatible?

Define whether compatibility means:

- source compatibility;
- binary compatibility;
- protocol compatibility;
- configuration compatibility;
- persisted-data compatibility.

These are different promises.

### Question 5: Who owns the lifecycle?

Define initialization, activation, shutdown, resource cleanup, and failure recovery.

An extension mechanism without a lifecycle contract is incomplete.

### Question 6: Can the team maintain the mechanism?

Account for testing, documentation, security, compatibility, and operational costs.

If the answer is no, reduce the scope of the extension system.

## 12. Common mistakes

### Using trait objects for every abstraction

Traits do not require dynamic dispatch. If the concrete implementation is known at compile time, generics may express the design more directly.

### Turning every enum into a plugin

A small closed set of alternatives is often better represented by an enum.

### Treating Cargo features as runtime configuration

Cargo features select code during compilation. They do not load new implementations into a running process.

### Assuming a workspace creates runtime extensibility

Workspace crates organize source and build dependencies. They do not independently create a plugin loader.

### Assuming Rust has a stable general-purpose plugin ABI

Rust's native type layouts and trait-object representations should not be treated as stable binary contracts across independently compiled dynamic libraries.

### Exposing the entire application to plugins

A broad application context creates coupling and gives extensions more authority than they may need.

Expose specific capabilities instead.

### Building a plugin system without lifecycle rules

Initialization, failure, shutdown, resource cleanup, and compatibility must all be defined.

### Ignoring feature combinations

Conditional compilation can create many configurations. Test and document the combinations that matter.

### Overengineering for hypothetical requirements

An extension mechanism has ongoing costs. Do not introduce one unless the expected benefit justifies those costs.

## Exercises

1. Replace a plugin trait with an enum where variants are closed. Explain why the enum better represents the actual set of supported implementations.
2. Define a stable plugin capability. Specify the operations the plugin may perform, the resources it can access, and the errors it can return.
3. Add a semantic versioning policy. Identify which changes are compatible, which are breaking, and how deprecated functionality will be handled.
4. Remove an unused abstraction. Explain what complexity disappears and whether the simpler design limits any real requirement.
5. Explain one unsafe ABI boundary avoided by a process boundary. Describe which memory-sharing and binary-compatibility assumptions no longer need to cross that boundary, and which protocol and security concerns remain.

## Chapter summary

Rust offers several mechanisms for extensibility, but each makes a different architectural promise.

- Enums represent a closed set of alternatives.
- Generics provide compile-time variation.
- Trait objects provide runtime polymorphism.
- Cargo features select optional build-time capabilities.
- Workspace crates organize independently maintained source components.
- Native plugin boundaries require deliberate ABI design.
- External processes provide stronger isolation through explicit protocols.

These mechanisms are not interchangeable.

A maintainable architecture begins by identifying who controls implementations, when implementations are selected, what compatibility is required, and how much isolation is needed.

It then chooses the smallest mechanism that satisfies those requirements.

Extensibility should not be measured by how many ways a system can accept new behavior. It should be measured by how safely and predictably the system can evolve without making every change more expensive.

## Part VI complete

Part VI examined the Rust-specific design constraints that influence architecture:

- ownership and borrowing;
- lifetimes and API boundaries;
- shared ownership and interior mutability;
- smart pointers and dispatch;
- type-state and compile-time validation;
- generic associated types and pinning;
- concurrency and memory ordering;
- asynchronous interfaces, cancellation, and backpressure;
- extensibility and compatibility.

Together, these chapters connect Rust's type system and resource model to practical software architecture.

The next part applies these ideas to complete systems. Instead of studying a pattern in isolation, the case studies will begin with requirements, identify responsibilities and constraints, compare possible designs, and build toward coherent architectures.

## References

- [The Rust Book — Advanced Traits](https://doc.rust-lang.org/book/ch20-02-advanced-traits.html): Trait design, associated types, and advanced trait features.
- [The Rust Reference — Trait Objects](https://doc.rust-lang.org/reference/types/trait-object.html): Trait-object representation and dynamic dispatch.
- [The Rust Reference — `#[non_exhaustive]`](https://doc.rust-lang.org/reference/attributes/type_system.html#the-non_exhaustive-attribute): Public API evolution for enums and structs.
- [The Cargo Book — Features](https://doc.rust-lang.org/cargo/reference/features.html): Optional dependencies, conditional compilation, feature combinations, and feature documentation.
- [The Cargo Book — SemVer Compatibility](https://doc.rust-lang.org/cargo/reference/semver.html): Compatibility considerations for public Rust APIs and Cargo packages.
- [The Cargo Book — Workspaces](https://doc.rust-lang.org/cargo/reference/workspaces.html): Organizing related packages in a shared workspace.
- [The Rust Reference — External Blocks and ABIs](https://doc.rust-lang.org/reference/items/external-blocks.html): Foreign calling conventions and ABI declarations.
- [The Rust Reference — Type Layout](https://doc.rust-lang.org/reference/type-layout.html): Rust type layout guarantees and representation attributes.