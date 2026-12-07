# Chapter 42 

# Configuration and Extensibility

## Learning objectives

By the end of this chapter, you should be able to:

- Parse configuration once at the application boundary.
- Convert external configuration values into validated domain types.
- Separate configuration loading from configuration validation.
- Distinguish application policy from deployment-specific settings.
- Choose between enums, traits, plugin registries, feature flags, and compile-time modules.
- Understand when an application needs runtime extensibility and when a closed set of variants is sufficient.
- Design safe configuration reload mechanisms.
- Separate secret management from ordinary application configuration.
- Avoid turning every application decision into a runtime configuration option.

## 1. The server with a string configuration maze

Imagine a server application that reads configuration from environment variables.

Initially, it needs only a port:

```rust
let port = std::env::var("PORT")
    .unwrap_or_else(|_| "8080".to_owned())
    .parse::<u16>()
    .unwrap_or(8080);
```

Later, the application needs more settings:

- Number of workers.
- Request timeout.
- Maximum upload size.
- Database connection limit.
- Whether a particular feature is enabled.
- External service URLs.
- Logging level.

Developers start reading environment variables wherever they need them.

One module reads `WORKERS`, another reads `REQUEST_TIMEOUT`, and another checks whether `ENABLE_CACHE` is set.

Eventually, the application becomes dependent on strings scattered throughout its codebase.

This creates several problems.

**Inconsistent defaults:** Different components may interpret a missing setting differently.

**Repeated parsing:** The same value may be converted from a string multiple times.

**Runtime surprises:** Invalid configuration may remain undetected until a particular code path executes.

**Testing difficulties:** Tests depend on environment variables that may be shared across the process.

**Tight coupling:** Business logic starts depending on deployment-specific names and representations.

The underlying problem is that external configuration is being treated as application state rather than input that must be interpreted and validated.

A better approach is to parse configuration at the boundary and give the rest of the application validated values.

## 2. Configuration belongs at the application boundary

Configuration usually enters an application through external sources:

- Environment variables.
- Configuration files.
- Command-line arguments.
- Deployment manifests.
- Remote configuration services.
- Secret-management systems.

These sources have different representations, but the application should not need to understand all of them.

For example, an environment variable is a string:

```text
PORT=8080
WORKERS=4
```

The application needs actual values:

```rust
struct Config {
    port: u16,
    workers: usize,
}
```

The conversion from external representation to application configuration should happen at a clearly defined boundary.

```text
        EXTERNAL CONFIGURATION
                   |
          Environment variables
          Configuration files
          Command-line arguments
                   |
                   v
            CONFIGURATION
               LOADER
                   |
              Parse values
                   |
                   v
            CONFIGURATION
             VALIDATION
                   |
             Reject invalid
                 values
                   |
                   v
           VALIDATED CONFIG
                   |
                   v
            APPLICATION
```

Once configuration has been loaded and validated, application components should receive the values they need.

They should not repeatedly inspect environment variables.

### The original server example

The original chapter demonstrates this approach:

```rust
#[derive(Debug)]
struct Config {
    port: u16,
    workers: usize,
}

impl Config {
    fn from_env() -> Result<Self, &'static str> {
        let port = std::env::var("PORT")
            .unwrap_or_else(|_| "8080".to_owned())
            .parse()
            .map_err(|_| "invalid port")?;

        let workers = std::env::var("WORKERS")
            .unwrap_or_else(|_| "4".to_owned())
            .parse()
            .map_err(|_| "invalid workers")?;

        if workers == 0 {
            Err("workers must be positive")
        } else {
            Ok(Self { port, workers })
        }
    }
}

fn main() {
    println!("{:?}", Config::from_env());
}
```

This example demonstrates several important decisions:

1. The application defines a configuration structure.
2. External strings are parsed into typed values.
3. Defaults are applied when variables are unavailable.
4. Invalid values produce errors.
5. The application receives a validated `Config`.

The application does not need to repeatedly parse `PORT` or `WORKERS`.

### Missing values versus invalid values

There is an important distinction between a missing configuration value and an invalid one.

For example:

```text
PORT is missing
```

The application might have a reasonable default.

But:

```text
PORT=hello
```

The value was supplied, but it cannot be interpreted as a valid port.

These situations should not automatically be treated the same way.

A useful configuration policy is:

| Situation | Possible behavior |
|---|---|
| Missing optional value | Apply a documented default |
| Missing required value | Reject startup |
| Invalid supplied value | Reject startup |
| Unsupported value | Reject startup or apply an explicitly documented fallback |

Avoid silently replacing invalid configuration with defaults.

If an operator explicitly sets an invalid database connection limit, silently using another value can hide a deployment mistake.

### Configuration should be parsed once

A useful architectural rule is:

**Parse external configuration once, validate it, and pass the resulting values into the application.**

This does not mean every configuration value must be stored in one enormous struct.

Large applications can divide configuration into cohesive structures:

```rust
struct Config {
    server: ServerConfig,
    database: DatabaseConfig,
    logging: LoggingConfig,
}
```

The important point is that the values are interpreted at the boundary rather than repeatedly discovered throughout the application.

## 3. Validation: turning external values into meaningful types

Parsing converts representations.

Validation establishes whether those representations are acceptable for the application.

These are related but different operations.

Consider a port number.

Parsing a string into `u16` establishes that the value fits into an unsigned 16-bit integer.

It does not necessarily establish that the value is valid for the application's intended use.

For example, port zero has special meaning in some networking APIs: it can request that the operating system assign an available port. An application that requires a fixed listening port might want to reject zero.

A dedicated type can express this requirement:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ServerPort(u16);

impl ServerPort {
    fn new(value: u16) -> Result<Self, &'static str> {
        if value == 0 {
            return Err("port must be non-zero");
        }

        Ok(Self(value))
    }

    fn get(self) -> u16 {
        self.0
    }
}
```

Now the configuration can contain a validated port:

```rust
struct ServerConfig {
    port: ServerPort,
    workers: usize,
}
```

The application no longer receives an arbitrary integer where a valid server port is expected.

### Why use a dedicated type?

A dedicated type makes an invariant visible.

Instead of passing a generic `u16` everywhere, the application can communicate that a particular value has already passed validation.

This is an example of a newtype.

Newtypes are covered in greater detail in Chapter 50, but the underlying idea is simple: wrap a primitive value in a type that represents its meaning.

Other useful examples include:

- `PositiveWorkerCount`
- `RequestTimeout`
- `MaximumUploadSize`
- `DatabasePoolSize`
- `NonEmptyApiKey`
- `RetryLimit`

The point is not to create a wrapper around every integer or string.

Use dedicated types when they protect meaningful invariants or clarify the meaning of a value.

### Validation at the correct boundary

External configuration should be validated before it enters components that depend on it.

For example:

```text
"4"
 |
 v
Parse as usize
 |
 v
Check that workers > 0
 |
 v
Validated WorkerCount
 |
 v
Application
```

This avoids repeatedly checking the same invariant in unrelated modules.

However, validation should still exist at the appropriate domain boundary when a value can arrive through multiple routes.

Configuration validation does not replace domain validation.

A worker count may come from configuration, but an order amount may come from an API request. Both need appropriate validation at their respective boundaries.

## 4. Configuration is not the same as application policy

A useful distinction is between deployment-specific configuration and application policy.

**Configuration describes how an application instance should operate in a particular environment.**

**Policy describes the rules governing what the application is allowed or expected to do.**

For example:

| Setting or rule | Typical classification |
|---|---|
| Listening port | Deployment configuration |
| Number of worker threads | Operational configuration |
| Database connection URL | Infrastructure configuration |
| Logging level | Operational configuration |
| Maximum permitted withdrawal | Domain or business policy |
| Whether an order can be paid twice | Domain invariant |
| Whether a user is eligible for a promotion | Business policy |

The distinction matters because changing a deployment setting should not accidentally change a fundamental business rule.

For example, an application may allow an operator to configure a request timeout.

But whether a customer is permitted to withdraw more money than their balance is not merely an operational setting.

It is a domain rule.

Some business policies are legitimately configurable. A business may allow an administrator to change transaction limits or discount thresholds.

In that situation, configuration is supplying a policy value. The domain still needs to validate and apply it correctly.

The important question is:

**Is this value describing the deployment, or is it changing the rules of the application?**

That answer determines where it belongs and how it should be controlled.

## 5. Separate secrets from ordinary configuration

Not every configuration value has the same security requirements.

A server port is not equivalent to a database password.

Sensitive values include:

- Database credentials.
- API tokens.
- Private keys.
- Signing secrets.
- Encryption keys.
- Cloud provider credentials.

These are secrets and should be handled through an appropriate secret-management mechanism.

A common mistake is to treat all configuration as harmless environment variables and print the entire configuration structure for debugging.

For example:

```rust
println!("{:?}", config);
```

If `Config` contains credentials, this can accidentally expose them in logs.

A safer design separates ordinary configuration from sensitive material.

```rust
struct Config {
    server: ServerConfig,
    database: DatabaseConfig,
}

struct DatabaseConfig {
    host: String,
    username: String,
}

struct DatabaseCredentials {
    password: String,
}
```

This is only an illustration of the separation. A production application should use an appropriate secret source and avoid accidentally logging or exposing the secret-bearing type.

The application may receive ordinary settings from environment variables or configuration files, while retrieving credentials from a secret manager or protected deployment mechanism.

The exact mechanism depends on the deployment environment.

The architectural principle is that secret loading, access, rotation, and exposure should be deliberate responsibilities.

### Secret rotation

Some credentials change during the lifetime of an application.

For example, an API token may be rotated without rebuilding the application.

This introduces a lifecycle question:

- When is the secret loaded?
- Which component owns it?
- How are active clients updated?
- What happens to requests already using the old credential?
- How is the old credential retired?

These concerns are not solved simply by storing a password in a configuration struct.

They belong to the design of the infrastructure and resource lifecycle.

## 6. Choosing the right extensibility mechanism

Configuration determines how an application instance behaves.

Extensibility determines how an application can support different behaviors or implementations.

The original chapter identifies four major mechanisms:

- Enums for closed build-time modes.
- Traits or registries for runtime plugins.
- Feature flags for staged rollout.
- Configuration objects for deployment behavior.

It also identifies source modules for compile-time variants.

These mechanisms are related, but they solve different problems.

The correct choice depends on whether the set of variants is closed or open, and whether selection happens at compile time or runtime.

## 7. Enums for closed sets of variants

Suppose an application supports three compression algorithms:

- None.
- Gzip.
- Zstandard.

If these are the only supported options, an enum is a natural representation.

```rust
enum Compression {
    None,
    Gzip,
    Zstandard,
}
```

The application can select the behavior through a match:

```rust
fn compress(
    data: &[u8],
    algorithm: Compression,
) -> Vec<u8> {
    match algorithm {
        Compression::None => data.to_vec(),
        Compression::Gzip => {
            // Compression implementation.
            data.to_vec()
        }
        Compression::Zstandard => {
            // Compression implementation.
            data.to_vec()
        }
    }
}
```

The implementation bodies are placeholders; the example demonstrates the selection structure.

An enum is appropriate because the set of supported variants is known.

### Why enums are useful

Enums provide:

- Explicitly defined alternatives.
- Exhaustive matching.
- Compile-time checking when variants are added.
- No requirement for runtime plugin discovery.
- A straightforward representation of mutually exclusive choices.

Suppose a new compression variant is added:

```rust
enum Compression {
    None,
    Gzip,
    Zstandard,
    Brotli,
}
```

The compiler can identify match expressions that do not handle the new variant.

This is a useful property when the application owns the complete set of alternatives.

### When an enum is insufficient

Now imagine a desktop application that allows third-party developers to provide compression implementations.

The application cannot know every possible compression implementation at compile time.

A closed enum becomes restrictive.

Adding a new variant requires modifying and rebuilding the application itself.

This is a situation where a trait-based extension point may be more appropriate.

## 8. Traits for interchangeable behavior

A trait defines a capability that different implementations can provide.

For example:

```rust
trait Compressor {
    fn compress(&self, input: &[u8]) -> Vec<u8>;
}
```

Different implementations can satisfy this contract.

```rust
struct IdentityCompressor;

impl Compressor for IdentityCompressor {
    fn compress(&self, input: &[u8]) -> Vec<u8> {
        input.to_vec()
    }
}

struct CustomCompressor;

impl Compressor for CustomCompressor {
    fn compress(&self, input: &[u8]) -> Vec<u8> {
        // Actual compression implementation.
        input.to_vec()
    }
}
```

The application can work with an implementation through the trait.

This separates the capability from the concrete implementation.

### Generic dispatch

One approach is to use generics:

```rust
fn process<C: Compressor>(
    compressor: &C,
    input: &[u8],
) -> Vec<u8> {
    compressor.compress(input)
}
```

The compiler knows the concrete type used for each instantiation.

This is static dispatch.

It is useful when the set of implementations is determined by the program's composition at compile time.

### Dynamic dispatch

If the application needs to choose an implementation at runtime, a trait object can be useful.

```rust
fn process(
    compressor: &dyn Compressor,
    input: &[u8],
) -> Vec<u8> {
    compressor.compress(input)
}
```

The concrete implementation is selected at runtime through dynamic dispatch.

A collection of trait objects can store different implementations behind one interface, subject to the trait-object requirements.

### Trait versus plugin

A trait alone does not create a complete plugin system.

It defines a contract.

A plugin architecture also needs to address:

- How implementations are discovered.
- How they are registered.
- How they are instantiated.
- How configuration is supplied.
- How failures are reported.
- How plugin lifetimes are managed.
- How compatibility is maintained.

A trait is often the foundation of an extension point, but discovery and lifecycle management are separate architectural concerns.

This connects to Chapter 34, *Plugin Architectures and Capability Boundaries*.

## 9. Registries for runtime extensibility

A registry stores available implementations and allows the application to select one.

For example, an application may support different exporters:

- JSON exporter.
- CSV exporter.
- XML exporter.

A simplified registry could look like this:

```rust
use std::collections::HashMap;

trait Exporter {
    fn export(&self, data: &[u8]) -> Vec<u8>;
}

struct ExporterRegistry {
    exporters: HashMap<String, Box<dyn Exporter>>,
}

impl ExporterRegistry {
    fn new() -> Self {
        Self {
            exporters: HashMap::new(),
        }
    }

    fn register(
        &mut self,
        name: String,
        exporter: Box<dyn Exporter>,
    ) {
        self.exporters.insert(name, exporter);
    }

    fn get(
        &self,
        name: &str,
    ) -> Option<&dyn Exporter> {
        self.exporters.get(name).map(Box::as_ref)
    }
}
```

The registry provides a central location for registering and retrieving implementations.

A caller can request an exporter by name without knowing its concrete type.

### Why use a registry?

A registry is useful when:

- Implementations are selected at runtime.
- Multiple implementations share a capability.
- Components need to be registered dynamically during initialization.
- The application supports optional extensions.
- The application needs a centralized discovery mechanism.

### Registries introduce responsibilities

A registry also creates new design questions.

What happens when two plugins register the same name?

Can a plugin be removed after registration?

Can a plugin be replaced while requests are using it?

How are initialization failures reported?

Does the registry own plugin instances, or does it borrow them?

How are incompatible plugins rejected?

A registry is not automatically a good design simply because it makes registration possible.

It should exist when runtime selection or discovery is an actual requirement.

### In-process plugins versus dynamically loaded plugins

There is an important distinction between two kinds of extensibility.

**In-process registration:** Plugins are already compiled into the application or linked as dependencies. They are registered during initialization.

**Dynamic loading:** Plugins are discovered and loaded after the application has been built, potentially from shared libraries or another runtime mechanism.

A trait-object registry can support the first approach, but it does not automatically solve dynamic library loading.

Dynamically loaded plugins introduce additional concerns:

- ABI compatibility.
- Versioning.
- Memory ownership across library boundaries.
- Plugin unloading.
- Isolation and security.
- Dependency compatibility.

Do not assume that a Rust trait can be passed safely across arbitrary dynamic library boundaries without a deliberate ABI strategy.

For many applications, compile-time linked plugins registered at startup are sufficient.

## 10. Feature flags for staged rollout

Feature flags control whether a capability is enabled.

For example:

```rust
struct FeatureConfig {
    enable_search: bool,
    enable_new_checkout: bool,
    enable_recommendations: bool,
}
```

The application can use these values to enable or disable behavior.

Feature flags are useful for:

- Gradual feature rollout.
- Testing new behavior.
- Disabling a problematic feature.
- Supporting different deployment environments.
- Controlling optional capabilities.

### Feature flags are not the same as Rust Cargo features

The term *feature flag* can refer to different mechanisms.

**Runtime feature flags** are values evaluated while the application is running.

For example, an administrator may enable a new checkout flow without rebuilding the application.

**Cargo features** are compile-time configuration options declared in `Cargo.toml`.

They control which optional code or dependencies are included during compilation.

For example:

```toml
[features]
default = []
compression = []
```

Code can then be conditionally compiled:

```rust
#[cfg(feature = "compression")]
fn compression_available() -> bool {
    true
}
```

The two mechanisms solve different problems.

A runtime feature flag can change behavior without recompiling the application, assuming the relevant implementation is already present.

A Cargo feature changes what is compiled into the binary.

### Feature-flag complexity

Feature flags can become difficult to manage when they accumulate.

Consider:

```text
NEW_CHECKOUT=true
NEW_PRICING=true
LEGACY_PAYMENT=false
NEW_INVENTORY=true
```

The application may now have many possible combinations of behavior.

Some combinations might be invalid or untested.

A growing collection of flags can create a configuration state space that becomes difficult to reason about.

Good feature-flag management requires:

- Clear ownership.
- Documented purpose.
- Defined defaults.
- Valid combinations.
- Tests for important combinations.
- A plan for removing temporary rollout flags.

Feature flags should not become permanent substitutes for a coherent architecture.

## 11. Configuration objects for deployment behavior

A configuration object groups values that determine how an application instance operates.

For example:

```rust
struct RetryConfig {
    max_attempts: usize,
    initial_delay_ms: u64,
}

struct HttpClientConfig {
    timeout_ms: u64,
    retry: RetryConfig,
}
```

A client can receive this configuration during construction.

```rust
struct HttpClient {
    config: HttpClientConfig,
}

impl HttpClient {
    fn new(config: HttpClientConfig) -> Self {
        Self { config }
    }
}
```

The client does not need to read environment variables itself.

The composition root can load the configuration and construct the client.

### Why configuration objects matter

They make dependencies explicit.

Instead of a component silently reading global environment variables, its constructor shows which settings it needs.

This improves:

- Testability.
- Reusability.
- Dependency visibility.
- Environment independence.
- Control over initialization.

A test can construct a client with a short timeout, while production uses a different configuration.

The component does not need to know where the values originated.

### Avoid configuration objects that become global dumping grounds

A single configuration structure containing every setting in a large application can become difficult to maintain.

It may also encourage components to depend on unrelated settings.

Prefer cohesive configuration structures.

For example:

```rust
struct ApplicationConfig {
    server: ServerConfig,
    storage: StorageConfig,
    logging: LoggingConfig,
}
```

A component should generally receive only the configuration it needs.

This is another application of dependency management: explicit dependencies are easier to understand than unrestricted access to global configuration.

## 12. Compile-time modules for fixed variants

Sometimes the application needs different implementations, but the selection is known at build time.

For example, an application may support two storage implementations:

- An in-memory store for tests.
- A production database store.

If the choice is made when building the application, compile-time module selection can be appropriate.

Rust supports conditional compilation through attributes such as `#[cfg(...)]`.

```rust
#[cfg(feature = "memory-store")]
mod storage {
    pub struct Store;
}

#[cfg(feature = "database-store")]
mod storage {
    pub struct Store;
}
```

This is a simplified illustration. A real project must also ensure that incompatible feature combinations are rejected and that the selected modules expose compatible interfaces.

### Why compile-time selection?

It can provide:

- No runtime selection overhead.
- Exclusion of unused implementations.
- Compile-time validation of the selected configuration.
- Clear separation of build-specific code.

However, compile-time selection requires rebuilding to change the selected implementation.

If an operator must switch between implementations without rebuilding, runtime configuration or a plugin mechanism may be more appropriate.

### Compile-time versus runtime selection

| Requirement | Suitable mechanism |
|---|---|
| Small, known set of variants | Enum |
| Interchangeable implementations selected during construction | Trait or generics |
| Different implementations selected at runtime | Trait objects or registry |
| Optional code compiled into the binary | Cargo features |
| Runtime rollout of existing behavior | Runtime feature flags |
| Build-specific implementation | Conditional compilation |
| Environment-specific operational values | Configuration objects |

These mechanisms can also be combined.

For example, Cargo features may determine which implementations are available, while a runtime configuration value selects among the implementations included in the binary.

The important distinction is when the choice is made and who is allowed to make it.

## 13. Open versus closed extensibility

A useful way to choose an extensibility mechanism is to ask whether the set of possible variants is closed or open.

### Closed set

A closed set means the application knows all valid alternatives.

Examples:

- Three supported compression algorithms.
- A fixed set of internal operating modes.
- A known collection of payment states.
- A fixed protocol version enum.

Enums are often appropriate because the compiler can verify that the alternatives are handled.

### Open set

An open set means new implementations may be introduced without modifying the central application code.

Examples:

- Third-party exporters.
- External authentication providers.
- User-installed plugins.
- Independently developed storage adapters.

Traits and registries are often more appropriate because they allow implementations to satisfy a shared capability contract.

### The danger of making everything open

An application does not become better merely because everything is extensible.

Suppose a program has exactly two internal processing modes.

Introducing a plugin registry, dynamic registration, configuration-driven lookup, and runtime lifecycle management may create unnecessary complexity.

An enum might be simpler, safer, and easier to maintain.

Extensibility has a cost.

Use it when there is a real need for independent implementations, runtime selection, or future variation.

Do not introduce a plugin architecture merely because plugins sound flexible.

## 14. Reloading configuration safely

So far, configuration has been loaded during application startup.

But some applications need configuration changes while they are running.

Examples include:

- Changing log levels.
- Updating feature flags.
- Adjusting rate limits.
- Rotating credentials.
- Changing operational thresholds.

Restarting the entire application for every configuration change may be undesirable.

However, reloading configuration is more complicated than simply rereading a file.

### The naive approach

Imagine an application that updates individual configuration fields one at a time.

```text
Read new configuration
        |
Update timeout
        |
Update retry count
        |
Update connection limit
```

Another thread may read the configuration between these updates.

It could observe a partially updated state.

For example, it might see a new timeout with an old retry count.

If the settings are related, this can create inconsistent behavior.

### Replace configuration as one validated snapshot

A safer conceptual design is:

1. Load a complete candidate configuration.
2. Parse every value.
3. Validate the complete configuration.
4. Construct a new immutable configuration snapshot.
5. Publish the new snapshot atomically.
6. Allow new operations to use the new snapshot.

```text
       EXISTING CONFIGURATION
                  |
            Application runs
                  |
                  v
          Load new configuration
                  |
                  v
              Validate
                  |
           +------+------+
           |             |
         Invalid        Valid
           |             |
           v             v
        Reject        Build new
        reload        snapshot
                         |
                         v
                 Publish snapshot
                         |
                         v
                  New operations
                  use new values
```

This avoids exposing partially updated configuration.

### Configuration snapshots

A configuration snapshot is a complete, internally consistent version of the application's settings.

An operation can read one snapshot and use its values throughout that operation.

This is useful when multiple settings must change together.

In Rust, a snapshot might be represented by an immutable structure shared through an appropriate ownership mechanism.

For example, an application could publish an `Arc<Config>` and replace the shared reference when a new configuration is accepted.

The exact synchronization mechanism depends on the concurrency model.

The key requirement is that readers should observe a complete old configuration or a complete new configuration, not a mixture of both.

### Not every setting can be reloaded safely

Some settings affect resources that are initialized once.

For example:

- Listening addresses.
- Bound network sockets.
- Thread-pool construction.
- Database pool initialization.
- Cryptographic key material used by active sessions.

Changing a value in memory does not automatically reconfigure the resource that was created using the previous value.

The application needs an explicit transition strategy.

It may need to:

- Create a replacement resource.
- Validate that the replacement works.
- Switch new operations to it.
- Allow existing operations to finish.
- Release the old resource safely.

This connects configuration reload to ownership and resource lifecycle management, which become major topics in Part VI.

### Configuration reload is not automatically a transaction

Replacing an in-memory configuration snapshot can be atomic from the application's perspective.

But updating external systems may involve several operations.

For example, rotating credentials may require updating a secret, rebuilding a client, and changing active connections.

Those steps can fail independently.

The application needs a deliberate recovery strategy rather than assuming that a successful configuration parse means the entire reload succeeded.

## 15. Testing configuration and extensibility

Configuration should be tested independently from the external mechanism used to load it.

A useful design separates:

- Reading external values.
- Parsing representations.
- Validating settings.
- Constructing the final configuration.

This allows most configuration tests to use ordinary values rather than modifying the process environment.

For example, a validation function could receive already parsed values:

```rust
fn validate_config(
    port: u16,
    workers: usize,
) -> Result<ServerConfig, &'static str> {
    if port == 0 {
        return Err("port must be non-zero");
    }

    if workers == 0 {
        return Err("workers must be positive");
    }

    Ok(ServerConfig { port, workers })
}
```

This function can be tested without environment variables.

Tests should cover:

- Valid values.
- Missing values and defaults.
- Invalid numeric representations.
- Out-of-range values.
- Values that violate application invariants.
- Incompatible combinations of settings.

Extensibility mechanisms also need tests.

For a registry, test duplicate registration and missing implementations.

For an enum, test each supported variant.

For feature flags, test important combinations.

For configuration reload, test that invalid candidate settings do not replace the currently active configuration.

## 16. Common mistakes

### Mistake 1: Reading environment variables everywhere

This spreads deployment-specific details throughout the application.

Load and validate configuration at the boundary, then pass the resulting values to components.

### Mistake 2: Treating parsing as complete validation

A string successfully parsed into an integer may still violate application requirements.

Validate meaningful invariants before using the value.

### Mistake 3: Silently replacing invalid values with defaults

Defaults are appropriate for missing optional settings.

They should not automatically hide explicitly supplied invalid values.

### Mistake 4: Treating business rules as ordinary deployment settings

An operational setting and a domain invariant have different responsibilities.

A configurable policy should still be validated and enforced by the domain.

### Mistake 5: Putting secrets in ordinary debug output

Configuration structures may contain credentials or tokens.

Avoid logging sensitive values and use appropriate secret-management mechanisms.

### Mistake 6: Using plugins when an enum is sufficient

A closed set of variants does not need a dynamic plugin architecture.

Prefer the simplest mechanism that satisfies the actual requirement.

### Mistake 7: Confusing Cargo features with runtime feature flags

Cargo features determine what is compiled.

Runtime flags determine which available behaviors are enabled during execution.

They have different lifecycles and operational consequences.

### Mistake 8: Reloading configuration field by field

Readers may observe inconsistent combinations.

Validate a complete candidate configuration and publish it as a coherent snapshot.

### Mistake 9: Assuming every setting can be reloaded

Some configuration changes require rebuilding or replacing resources.

A reload mechanism must account for the lifecycle of those resources.

### Mistake 10: Making configuration globally accessible to every component

This hides dependencies and encourages components to depend on unrelated settings.

Pass cohesive configuration values to the components that need them.

## 17. Exercises

1. **Add TLS configuration validation:** Extend the server configuration with TLS-related settings. Validate that required certificate and key information is present when TLS is enabled. Explain which values belong in ordinary configuration and which should be treated as secrets.

2. **Define a reload protocol:** Design a configuration reload mechanism that loads a complete candidate configuration, validates it, and publishes it without exposing partially updated values. Explain what should happen if validation fails.

3. **Implement closed enum feature selection:** Design an enum for a fixed set of processing modes. Explain why an enum is more suitable than a plugin registry when the alternatives are known and controlled by the application.

4. **Separate secret loading from policy:** Design an application configuration system that retrieves operational settings separately from credentials. Explain how the application can use a secret without exposing it through logs or domain types.

5. **Test invalid and missing environment values:** Write tests for the server configuration example. Cover missing values, defaults, invalid numeric strings, zero workers, and invalid port values. Explain why validation tests should not need to modify global environment variables when the validation logic can be tested independently.

6. **Choose an extensibility mechanism:** An application supports three built-in storage modes today, but may eventually allow third-party storage implementations. Explain how your choice of enum, trait, or registry would change as the requirement evolves.

7. **Distinguish build-time and runtime features:** Design a feature that must be excluded from certain builds and another that should be enabled gradually in production. Explain why Cargo features and runtime feature flags are not interchangeable.

8. **Handle a failed configuration reload:** A new configuration is valid, but creating a replacement database connection pool fails. Explain whether the application should keep using the old pool, stop accepting requests, or take another recovery action. Justify the choice in terms of resource lifecycle and operational safety.

## Chapter summary

Configuration and extensibility determine how an application adapts to different environments and future requirements.

Configuration should be loaded at the boundary, parsed once, validated, and passed into application components as typed values. External strings should not become hidden dependencies throughout the codebase.

Secrets require deliberate handling because they have different security and lifecycle requirements from ordinary settings.

Extensibility mechanisms should match the nature of the variation:

- Enums represent closed sets of alternatives.
- Traits define shared capabilities.
- Registries support runtime discovery and selection.
- Feature flags control available or enabled behavior.
- Configuration objects supply deployment-specific values.
- Conditional compilation and Cargo features select build-time variants.

Configuration reload should replace complete validated snapshots rather than expose partially updated state. Resource changes require additional lifecycle and recovery decisions.

The central principle is:

**Make external configuration explicit and validated. Make extensibility proportional to the variation the application actually needs.**