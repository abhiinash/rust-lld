# Chapter 34

# Plugin Architectures and Capability Boundaries

## Learning objectives

By the end of this chapter, you should be able to:

- define stable capabilities that plugins can use;
- distinguish plugin registration from dynamic loading;
- design a plugin registry using Rust traits and dynamic dispatch;
- control what a plugin can access through explicit capabilities;
- manage plugin identity, permissions, versions, and lifecycle;
- understand the limitations of native Rust dynamic libraries;
- distinguish source plugins, compiled-in plugins, native libraries, WebAssembly plugins, and separate-process plugins;
- isolate plugin failures and resources;
- prevent plugins from bypassing domain invariants;
- choose an appropriate isolation boundary for an extensible application.

---

## 1. The problem: an application that needs new behavior

Imagine building a report-generation application.

Initially, it supports two output formats:

- plain text;
- HTML.

The report service receives structured data and converts it into the requested format.

Later, users request additional formats:

- PDF;
- CSV;
- XML;
- custom enterprise formats;
- formats supplied by third-party developers.

One approach is to keep adding conditions to the report service:

```rust
fn generate_report(format: &str, report: &Report) -> Vec<u8> {
    match format {
        "text" => {
            // Generate plain text.
            todo!()
        }

        "html" => {
            // Generate HTML.
            todo!()
        }

        "pdf" => {
            // Generate PDF.
            todo!()
        }

        "csv" => {
            // Generate CSV.
            todo!()
        }

        _ => {
            // Unknown format.
            todo!()
        }
    }
}
```

This works while the number of formats is small.

As new formats are introduced, however, the central report service must continually change.

The application becomes responsible for knowing every available implementation.

There is another problem: different teams may want to develop and maintain their own formats. The application should not need to understand their internal implementation details.

This is where a plugin architecture becomes useful.

Instead of building every extension directly into the central application, define a stable interface that extensions can implement.

The application discovers or registers implementations and uses them through that interface.

```text
                Report Application
                       |
                       v
                Plugin Registry
                       |
          +------------+------------+
          |            |            |
          v            v            v
       Text         HTML          PDF
       Plugin       Plugin        Plugin
```

The application knows what a plugin can do, not necessarily how it does it.

This is the central idea:

**A plugin architecture allows an application to extend its behavior through explicitly defined extension boundaries.**

---

## 2. What makes something a plugin?

A plugin is an independently developed or separately maintained extension that adds behavior to a host application through an agreed interface.

A plugin architecture generally has four important parts:

1. **Host application:** owns the main application and its domain rules.
2. **Plugin contract:** defines what extensions must implement.
3. **Registry or loader:** makes plugins available to the host.
4. **Capability boundary:** determines what a plugin is allowed to access.

These responsibilities should be understood separately.

For example, a report plugin may implement a rendering interface, while the host decides which report data it receives and which output formats are available.

The plugin should not need direct access to the application's database, authentication system, or internal application state just to render a report.

### 2.1 Plugins are not necessarily dynamically loaded

The word *plugin* is often associated with loading a shared library at runtime.

That is only one possible implementation.

A plugin can be:

- compiled directly into the application;
- registered through configuration;
- compiled as a separate Rust crate and linked into the host;
- loaded from a native shared library;
- executed as a WebAssembly module;
- run as a separate process and accessed through a protocol.

These approaches have different deployment, compatibility, and security properties.

A plugin architecture is defined by its extension contract and boundary, not by a particular loading mechanism.

---

## 3. Defining a plugin contract with traits

Rust traits provide a natural way to define behavior that multiple implementations can share.

Let's return to the report application.

The host needs a common representation of a report:

```rust
#[derive(Debug, Clone)]
struct Report {
    title: String,
    rows: Vec<String>,
}
```

It also needs a contract that every report-format plugin must implement:

```rust
trait ReportPlugin: Send + Sync {
    fn format_name(&self) -> &str;

    fn render(
        &self,
        report: &Report,
    ) -> Result<Vec<u8>, ReportError>;
}
```

The trait defines two capabilities:

- identify the output format;
- render a report into bytes.

The host does not need to know how a particular plugin produces those bytes.

A text plugin can implement the interface:

```rust
struct TextPlugin;

impl ReportPlugin for TextPlugin {
    fn format_name(&self) -> &str {
        "text"
    }

    fn render(
        &self,
        report: &Report,
    ) -> Result<Vec<u8>, ReportError> {
        let mut output = report.title.clone();

        for row in &report.rows {
            output.push('\n');
            output.push_str(row);
        }

        Ok(output.into_bytes())
    }
}
```

An HTML plugin can implement the same contract:

```rust
struct HtmlPlugin;

impl ReportPlugin for HtmlPlugin {
    fn format_name(&self) -> &str {
        "html"
    }

    fn render(
        &self,
        report: &Report,
    ) -> Result<Vec<u8>, ReportError> {
        let mut output = String::from("<h1>");
        output.push_str(&escape_html(&report.title));
        output.push_str("</h1>");

        for row in &report.rows {
            output.push_str("<p>");
            output.push_str(&escape_html(row));
            output.push_str("</p>");
        }

        Ok(output.into_bytes())
    }
}

fn escape_html(input: &str) -> String {
    input
        .replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;')
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}
```

Both implementations satisfy `ReportPlugin`.

The host can use either implementation without depending on its concrete type.

### 3.1 Why `Send + Sync`?

The trait declaration includes:

```rust
trait ReportPlugin: Send + Sync
```

These bounds are useful when the application may share plugin instances across threads.

- `Send` means ownership of a value can safely move between threads.
- `Sync` means references to a value can safely be shared between threads.

A plugin registry containing `Box<dyn ReportPlugin>` can then be designed for appropriate cross-thread use, provided the registry and its surrounding access are also synchronized correctly.

These bounds are not universally required.

If the application is strictly single-threaded, a plugin trait without `Send + Sync` may be sufficient.

Choose the bounds according to the host's concurrency requirements rather than adding them automatically.

### 3.2 Why return `Result`?

A plugin can fail while rendering.

For example:

- a PDF renderer may fail to encode a document;
- a template may be invalid;
- a required resource may be unavailable;
- a report may contain unsupported data.

Returning `Result` allows the plugin to communicate failure explicitly.

A production application should use an error type that carries meaningful information:

```rust
#[derive(Debug)]
enum ReportError {
    InvalidInput(String),
    UnsupportedData(String),
    RenderingFailed(String),
}
```

This is more useful than returning an empty byte vector or silently producing incomplete output.

---

## 4. The plugin registry

The host needs a place to register and locate plugins.

A registry can use a `HashMap` whose keys identify formats and whose values are trait objects.

```rust
use std::collections::HashMap;

struct PluginRegistry {
    plugins: HashMap<String, Box<dyn ReportPlugin>>,
}
```

The use of `Box<dyn ReportPlugin>` is important.

Different plugins may have entirely different concrete types:

```text
TextPlugin
HtmlPlugin
PdfPlugin
CsvPlugin
```

They cannot all be stored directly in one homogeneous collection without a common representation.

A boxed trait object provides that common representation.

### 4.1 Registering plugins

A simple registry can support registration:

```rust
impl PluginRegistry {
    fn new() -> Self {
        Self {
            plugins: HashMap::new(),
        }
    }

    fn register(
        &mut self,
        plugin: Box<dyn ReportPlugin>,
    ) -> Result<(), String> {
        let name = plugin.format_name().to_owned();

        if self.plugins.contains_key(&name) {
            return Err(format!(
                "Plugin format already registered: {name}"
            ));
        }

        self.plugins.insert(name, plugin);

        Ok(())
    }
}
```

The registry obtains the plugin's name before moving the plugin into the map.

It also rejects duplicate format names.

This matters because silently replacing an existing plugin can change application behavior unexpectedly.

For example, imagine that an application registers its trusted PDF renderer and a later extension registers another plugin using the same name.

Should the new plugin replace the original one?

That should be an explicit policy, not an accidental side effect of inserting into a `HashMap`.

### 4.2 Rendering through the registry

The registry can expose a method that selects the requested plugin:

```rust
impl PluginRegistry {
    fn render(
        &self,
        name: &str,
        report: &Report,
    ) -> Result<Vec<u8>, ReportError> {
        let plugin = self
            .plugins
            .get(name)
            .ok_or_else(|| {
                ReportError::InvalidInput(
                    format!("Unknown format: {name}")
                )
            })?;

        plugin.render(report)
    }
}
```

The caller does not need to know whether the selected implementation is `TextPlugin`, `HtmlPlugin`, or another type.

The interaction looks like this:

```text
Caller
  |
  | render("html", report)
  v
Plugin Registry
  |
  | find "html"
  v
HtmlPlugin
  |
  | render(report)
  v
Rendered bytes
```

The registry is a lookup and dispatch mechanism.

It should not become the place where every plugin's domain-specific logic is implemented.

### 4.3 A complete small example

The following brings the pieces together:

```rust
use std::collections::HashMap;

#[derive(Debug, Clone)]
struct Report {
    title: String,
    rows: Vec<String>,
}

#[derive(Debug)]
enum ReportError {
    UnknownFormat(String),
    DuplicateFormat(String),
    RenderingFailed(String),
}

trait ReportPlugin: Send + Sync {
    fn format_name(&self) -> &str;

    fn render(
        &self,
        report: &Report,
    ) -> Result<Vec<u8>, ReportError>;
}

struct TextPlugin;

impl ReportPlugin for TextPlugin {
    fn format_name(&self) -> &str {
        "text"
    }

    fn render(
        &self,
        report: &Report,
    ) -> Result<Vec<u8>, ReportError> {
        let output = format!(
            "{}\n{}",
            report.title,
            report.rows.join("\n")
        );

        Ok(output.into_bytes())
    }
}

struct PluginRegistry {
    plugins: HashMap<String, Box<dyn ReportPlugin>>,
}

impl PluginRegistry {
    fn new() -> Self {
        Self {
            plugins: HashMap::new(),
        }
    }

    fn register(
        &mut self,
        plugin: Box<dyn ReportPlugin>,
    ) -> Result<(), ReportError> {
        let name = plugin.format_name().to_owned();

        if self.plugins.contains_key(&name) {
            return Err(
                ReportError::DuplicateFormat(name)
            );
        }

        self.plugins.insert(name, plugin);

        Ok(())
    }

    fn render(
        &self,
        name: &str,
        report: &Report,
    ) -> Result<Vec<u8>, ReportError> {
        let plugin = self
            .plugins
            .get(name)
            .ok_or_else(|| {
                ReportError::UnknownFormat(name.to_owned())
            })?;

        plugin.render(report)
    }
}

fn main() -> Result<(), ReportError> {
    let mut registry = PluginRegistry::new();

    registry.register(Box::new(TextPlugin))?;

    let report = Report {
        title: "Sales Report".to_owned(),
        rows: vec![
            "January: 120".to_owned(),
            "February: 150".to_owned(),
        ],
    };

    let output = registry.render("text", &report)?;

    println!("{}", String::from_utf8_lossy(&output));

    Ok(())
}
```

This is a process-local plugin registry. The plugin implementations are already part of the compiled application.

It demonstrates the extension contract and dynamic dispatch, but it does not dynamically load external binaries.

That distinction becomes important later.

---

## 5. Capability boundaries: what can a plugin access?

A plugin interface defines what behavior a plugin must provide.

A capability boundary defines what resources and operations it is allowed to use.

These are related but different concerns.

Suppose the report application provides plugins with this context:

```rust
struct PluginContext<'a> {
    base_directory: &'a str,
}
```

This gives the plugin a directory-related value, but it does not itself provide a controlled file-access API.

The plugin might still have access to other resources through global state, environment variables, process privileges, or other dependencies.

A capability boundary should make the available operations explicit.

For example:

```rust
trait ReportStorage {
    fn save(
        &self,
        name: &str,
        contents: &[u8],
    ) -> Result<(), StorageError>;
}

struct PluginContext<'a> {
    storage: &'a dyn ReportStorage,
}
```

The host can provide an implementation of `ReportStorage` that only permits saving files in an approved location.

The plugin receives the capability to save reports, not unrestricted access to the application's filesystem implementation.

### 5.1 Capabilities are explicit permissions

Imagine a plugin that needs to:

- read a report;
- save generated output;
- obtain the current time;
- write diagnostic messages.

The host can expose only those operations:

```text
Plugin
  |
  +---- Report Data
  |
  +---- Save Report Capability
  |
  +---- Clock Capability
  |
  +---- Logging Capability
```

It does not need to expose:

```text
Entire Application
  |
  +---- Database Credentials
  +---- User Authentication State
  +---- Internal Account Repository
  +---- Environment Variables
  +---- Arbitrary Filesystem Access
  +---- Administrative Operations
```

The difference is architectural containment.

A plugin that needs to save a report should not automatically receive access to the application's entire storage layer.

### 5.2 Least privilege

The principle of least privilege means giving a component only the permissions required to perform its responsibility.

In a plugin architecture, this means:

- expose the smallest useful interface;
- avoid passing unrestricted application objects;
- avoid global mutable state;
- avoid giving plugins database credentials directly;
- validate operations at the host boundary;
- distinguish read permissions from write permissions;
- make sensitive capabilities opt-in.

For example, a report-rendering plugin usually needs report data and perhaps a configuration value.

It should not need the ability to delete customer accounts.

### 5.3 Capabilities do not automatically create a security sandbox

This distinction is critical.

A Rust trait is an interface boundary, not a security boundary against malicious native code.

A plugin compiled into the same process can potentially access:

- process environment;
- files available to the process;
- network resources available to the process;
- global state;
- other libraries and operating-system facilities.

It may also contain unsafe code.

Passing a restricted `PluginContext` is good architectural design, but it does not prevent malicious in-process code from bypassing that interface.

If plugins are untrusted, stronger isolation is required.

Possible mechanisms include:

- a separate operating-system process with restricted permissions;
- a WebAssembly runtime with a carefully configured sandbox;
- operating-system sandboxing and resource limits;
- a restricted RPC interface between the host and plugin.

**An interface limits what well-behaved code is expected to use. A sandbox limits what code is able to do.**

Do not confuse the two.

---

## 6. Preventing plugins from bypassing domain invariants

A plugin should extend application behavior without becoming an alternative way to manipulate the application's domain state.

Consider an order-processing application.

The application has an invariant:

```text
An order cannot be marked as paid unless payment has been confirmed.
```

A badly designed plugin API might expose the entire order object with unrestricted mutation:

```rust
// Illustrative anti-pattern.
struct PluginContext {
    orders: Vec<Order>,
}
```

A plugin could then modify an order directly, bypassing the normal payment workflow.

A better design exposes a domain operation:

```rust
trait OrderOperations {
    fn request_refund(
        &self,
        order_id: OrderId,
    ) -> Result<RefundId, OrderError>;
}
```

The host owns the implementation.

It can validate:

- whether the order exists;
- whether the order is eligible for a refund;
- whether the caller has permission;
- whether the refund amount is valid;
- whether the operation must be recorded.

The plugin can request a refund, but it cannot directly rewrite the order's internal state.

This is an important architectural rule:

**Extensions should use the host's domain operations rather than bypassing the host's invariants.**

The host remains responsible for enforcing business rules.

This connects to encapsulation and information hiding from the foundations of the book.

---

## 7. Plugin identity, permissions, and versioning

A plugin registry that stores only a name and implementation is sufficient for a small demonstration.

A real plugin system needs more information.

A plugin may need:

- a stable identifier;
- a human-readable name;
- a version;
- a supported API version;
- a set of required capabilities;
- a description;
- an author or publisher;
- an enabled or disabled state.

For example:

```rust
struct PluginMetadata {
    id: String,
    name: String,
    version: String,
    api_version: u32,
}
```

This metadata helps the host decide whether the plugin is compatible.

### 7.1 Plugin version versus host API version

These are different concepts.

**Plugin version** identifies a release of the plugin itself.

**Host API version** identifies the contract the plugin expects from the application.

A plugin might be version `2.4.0` but still depend on host API version `1`.

The host should not assume that a plugin's own version tells it whether the plugin is compatible.

### 7.2 Compatibility policies

Possible policies include:

- exact API-version matching;
- supported version ranges;
- explicitly versioned interfaces;
- compatibility adapters;
- rejecting incompatible plugins during startup.

A plugin should fail early with a clear compatibility error rather than running with assumptions that no longer hold.

### 7.3 Permissions should be declared and enforced

A plugin might declare:

```text
report.read
report.write
clock.read
logging.write
```

But declaring a permission does not grant it.

The host must verify the requested permissions and provide only the corresponding capabilities.

For example, if a plugin requests `report.write` but the administrator has disabled write access, the host should not provide the storage capability.

A permission list is useful for configuration and auditing, but the actual enforcement happens at the capability boundary or operating-system boundary.

---

## 8. Plugin lifecycle and resource management

A plugin is not just a function that gets called.

It may own resources such as:

- database connections;
- file handles;
- background workers;
- network clients;
- caches;
- configuration state.

The host needs to decide how those resources are initialized and released.

A more complete plugin contract might include lifecycle methods:

```rust
trait ReportPlugin: Send + Sync {
    fn format_name(&self) -> &str;

    fn initialize(
        &mut self,
        config: &PluginConfig,
    ) -> Result<(), PluginError>;

    fn render(
        &self,
        report: &Report,
    ) -> Result<Vec<u8>, PluginError>;

    fn shutdown(&mut self) -> Result<(), PluginError>;
}
```

This is only one possible design.

The important question is whether plugins actually need explicit initialization and shutdown.

If a plugin owns resources whose lifetime is naturally handled by Rust's `Drop`, an explicit shutdown method may be unnecessary.

If the plugin needs to flush data, stop a worker, or perform a fallible cleanup operation, an explicit lifecycle method can be useful.

### 8.1 Dropping a plugin

For an ordinary in-process Rust plugin stored as a `Box<dyn ReportPlugin>`, dropping the box drops the concrete plugin value.

Rust's ownership system then runs its destructors.

However, `Drop` cannot return a `Result`.

If cleanup can fail and the host needs to know about that failure, an explicit shutdown operation may be necessary before the plugin is dropped.

### 8.2 Unloading is more complicated than dropping

Dropping an instance is not the same as unloading its executable code.

For a plugin compiled into the application, the implementation's machine code remains part of the application binary.

For a native dynamically loaded library, unloading code while function pointers, trait objects, destructors, or other values still refer to that library can be unsafe.

The host must ensure that all plugin-owned values and references are gone before the library is unloaded.

A plugin system should therefore define whether it supports:

- disabling a plugin;
- stopping a plugin;
- dropping a plugin instance;
- unloading its code;
- restarting it.

These are separate lifecycle operations.

---

## 9. Dynamic loading in Rust

The word *plugin* often suggests a shared library that can be loaded after the host application has started.

For example:

```text
application
    |
    +---- plugins/
            |
            +---- text_plugin
            +---- html_plugin
            +---- pdf_plugin
```

The host discovers the libraries and loads the selected implementation.

This is a familiar design in many native applications.

However, Rust introduces an important compatibility problem.

### 9.1 Why ordinary Rust trait objects are not a stable plugin ABI

Rust's trait-object representation and native type layout are not guaranteed to remain stable across compiler versions.

The same applies to many Rust-specific implementation details.

Consequently, this is not a safe general-purpose contract between independently compiled dynamic libraries:

```rust
// Conceptual only: not a stable cross-version plugin ABI.
trait Plugin {
    fn execute(&self);
}
```

A trait object compiled by one Rust compiler version should not automatically be assumed compatible with a host built using another compiler version.

There are additional concerns:

- memory layout;
- ownership transfer;
- allocator compatibility;
- panic behavior;
- trait-object representation;
- compiler and dependency versions.

A normal Rust trait is excellent for an in-process extension interface when the host and plugins are compiled together under a compatible build.

It is not, by itself, a stable ABI specification.

### 9.2 Native libraries with a C ABI

One possible approach is to expose a deliberately designed C-compatible interface.

For example, a plugin may expose a versioned function table containing function pointers and opaque handles.

Conceptually:

```text
Host
  |
  | calls versioned C ABI
  v
Native Plugin
  |
  +---- create instance
  +---- execute operation
  +---- destroy instance
```

The contract must define:

- exact data layouts;
- calling conventions;
- ownership of allocated memory;
- how errors are represented;
- how strings and buffers are passed;
- which side allocates and frees resources;
- version negotiation;
- how the plugin is shut down.

A C ABI avoids relying on Rust's unstable internal ABI, but it does not make the interface automatically safe.

The boundary still needs careful design and validation.

### 9.3 Compiled-in plugins

For many Rust applications, the simplest extension architecture is to place plugins in separate crates and compile them into the host.

For example:

```text
application/
    Cargo.toml

    crates/
        plugin-api/
        text-plugin/
        html-plugin/
        pdf-plugin/

    src/
        main.rs
        registry.rs
```

The application depends on the selected plugin crates and registers their implementations during startup.

This provides modular source organization and independently maintained implementations.

It does not provide runtime binary loading.

A new plugin generally requires rebuilding the application.

This is often a perfectly reasonable trade-off.

---

## 10. Alternative plugin isolation models

When the application needs stronger isolation or independently deployed plugins, other execution models become useful.

### 10.1 Source-level plugins

A source-level plugin is implemented in a separate module or crate and included in the application's build.

```text
Application
    |
    +---- Text Plugin Crate
    +---- HTML Plugin Crate
    +---- PDF Plugin Crate
```

**Advantages:**

- straightforward Rust types and traits;
- compiler checks interface compatibility;
- easy debugging;
- no runtime ABI contract;
- ordinary Rust ownership rules.

**Limitations:**

- generally requires rebuilding the host to add or update a plugin;
- plugin code runs inside the host process;
- no security isolation merely because code is in another crate.

This is often the best starting point for a controlled extension ecosystem.

### 10.2 Native dynamic libraries

A native library is loaded at runtime.

**Advantages:**

- independent deployment;
- plugins can be installed without rebuilding the entire host;
- direct native execution.

**Limitations:**

- requires a stable, explicitly designed ABI;
- memory ownership and resource cleanup are more complicated;
- crashes and memory corruption can affect the host;
- loading and unloading require careful lifecycle management.

Native dynamic loading is appropriate when its deployment advantages justify the ABI and safety work.

### 10.3 WebAssembly plugins

A WebAssembly runtime can execute plugins in a more constrained environment.

The host can provide selected imports or host functions.

For example:

```text
Host Application
       |
       v
WebAssembly Runtime
       |
       v
Plugin Module
       |
       +---- Allowed host functions
       +---- Restricted memory
       +---- Configured resources
```

A plugin might receive permission to:

- read report data;
- return formatted output;
- access a restricted logging interface.

It may not receive unrestricted filesystem or network access.

WebAssembly can provide a useful isolation boundary, but the host must configure imports, memory limits, execution limits, and other runtime policies correctly.

A WebAssembly module is not automatically safe merely because it uses WebAssembly.

### 10.4 Separate-process plugins

Another approach is to run each plugin in a separate operating-system process.

```text
+-------------------+
| Host Application  |
+-------------------+
          |
          | IPC / RPC
          |
          v
+-------------------+
| Plugin Process    |
+-------------------+
```

The host and plugin communicate through a protocol.

Possible transports include:

- standard input and output;
- Unix domain sockets;
- named pipes;
- local TCP connections;
- other IPC mechanisms.

This connects directly to Chapter 33: message passing can provide the communication boundary between independent components.

The plugin process can be restarted independently of the host, and operating-system permissions can restrict what it can access.

However, separate processes introduce their own costs:

- serialization and deserialization;
- communication latency;
- process management;
- protocol versioning;
- crash detection;
- authentication where relevant;
- resource limits.

A separate process provides a stronger isolation opportunity than an ordinary trait object, but the host still needs to configure operating-system permissions correctly.

### 10.5 Comparing the approaches

| Approach | Runtime loading | Isolation | Main trade-off |
|---|---|---|---|
| Compiled-in Rust plugin | No | Same process | Simple integration, rebuild required |
| Native shared library | Yes | Same process | ABI and memory-safety complexity |
| WebAssembly module | Usually | Runtime sandbox, if configured | Runtime and capability configuration |
| Separate process | Yes | Process boundary | IPC and process-management overhead |

There is no universally best plugin mechanism.

The right choice depends on whether the application values simplicity, independent deployment, security isolation, or performance most strongly.

---

## 11. Plugin failures and isolation

A plugin is external behavior from the host's perspective, even when it is compiled into the same executable.

It can return errors, consume excessive resources, panic, or behave unexpectedly.

The host should decide how much failure it can tolerate.

### 11.1 Ordinary errors

The easiest failure to handle is a plugin returning `Err`.

For example:

```rust
match plugin.render(&report) {
    Ok(output) => {
        // Continue with the output.
    }

    Err(error) => {
        // Record and report the failure.
    }
}
```

The host can log the failure and return an appropriate application error.

### 11.2 Panics

A plugin may panic instead of returning an error.

Rust's `catch_unwind` can catch an unwinding panic in certain circumstances:

```rust
let result = std::panic::catch_unwind(
    std::panic::AssertUnwindSafe(|| {
        plugin.render(&report)
    }),
);
```

The result distinguishes:

- a normal return from the plugin;
- an unwinding panic.

However, `catch_unwind` has important limitations:

- it catches unwinding panics, not aborting panics;
- it does not make the plugin's state automatically valid after a panic;
- it does not prevent memory exhaustion;
- it does not prevent infinite loops;
- it does not provide security isolation.

It should not be treated as a sandbox.

For untrusted plugins, a separate process or appropriately configured sandbox is a more meaningful failure boundary.

### 11.3 Resource limits

A plugin might process an extremely large report or enter an expensive computation.

A production system may need:

- maximum input sizes;
- execution deadlines;
- cancellation;
- memory limits;
- concurrency limits;
- restricted filesystem access;
- restricted network access.

A trait interface alone cannot reliably enforce all these restrictions on arbitrary in-process native code.

Some limits can be enforced by the host before and after calling a plugin. Stronger enforcement often requires a runtime or operating-system boundary.

---

## 12. Plugin configuration and discovery

A registry can be populated manually:

```rust
registry.register(Box::new(TextPlugin))?;
registry.register(Box::new(HtmlPlugin))?;
```

For a larger application, the host may use configuration to decide which plugins are enabled.

For example:

```toml
[plugins.text]
enabled = true

[plugins.html]
enabled = true

[plugins.pdf]
enabled = false
```

The host reads the configuration, constructs the allowed plugin implementations, and registers them.

This is configuration-based registration.

It should not be confused with dynamically discovering and loading arbitrary executable code.

The configuration might select among implementations already compiled into the application.

### 12.1 Discovery and trust

If plugins are downloaded or installed independently, discovery becomes a security-sensitive operation.

The host may need to verify:

- plugin identity;
- publisher or signing information;
- integrity of the downloaded artifact;
- API compatibility;
- declared permissions;
- administrator approval.

A plugin manifest is useful, but a manifest alone does not prove that the plugin is trustworthy.

The host should not treat an arbitrary plugin directory as a trusted source of executable code.

---

## 13. Testing plugin architectures

A plugin system needs tests for both individual implementations and the host's extension boundary.

### 13.1 Test a plugin independently

A text plugin should be tested against representative reports:

- empty reports;
- reports with multiple rows;
- special characters;
- unusually large input;
- invalid or unsupported content.

### 13.2 Test the registry

The registry should be tested for:

- successful registration;
- duplicate-name rejection;
- unknown format handling;
- dispatch to the correct implementation;
- propagation of plugin errors.

### 13.3 Test capability restrictions

If a plugin receives a storage capability, test that it cannot perform operations outside the capability's contract.

For example, provide a test implementation that records every attempted save operation.

Verify that the host does not expose unrelated administrative operations through that interface.

### 13.4 Test lifecycle behavior

If plugins have initialization and shutdown hooks, test:

- initialization failure;
- repeated shutdown;
- shutdown after rendering errors;
- cleanup of resources;
- behavior when a plugin is disabled.

### 13.5 Test the isolation boundary

If plugins run in separate processes or WebAssembly, test:

- process termination;
- malformed messages;
- invalid output;
- timeouts;
- memory or execution limits;
- incompatible protocol versions.

The stronger the isolation mechanism, the more important it is to test its failure behavior.

---

## 14. When to use a plugin architecture

A plugin architecture is useful when an application needs to support extensions without continually modifying its central implementation.

Good candidates include:

- report formatters;
- compiler extensions;
- editor extensions;
- authentication providers;
- storage backends;
- protocol adapters;
- logging outputs;
- application integrations;
- user-defined processing stages.

It is less useful when:

- there are only a few stable implementations;
- all behavior is controlled by one development team;
- a simple enum or trait implementation is sufficient;
- independent deployment is unnecessary;
- the extension boundary would add more complexity than it removes.

Do not build a plugin system just because an application has multiple implementations of an interface.

A Strategy implementation can select between algorithms. A plugin architecture additionally considers extension registration, compatibility, permissions, lifecycle, and often independent deployment.

A small application may only need Strategy and dependency injection.

A larger application may need a registry and explicit capabilities.

An application that executes untrusted third-party code may need process or runtime isolation.

---

## 15. Common mistakes

### 15.1 Treating a trait as a security boundary

A trait restricts the operations exposed through that interface.

It does not prevent arbitrary native code in the same process from accessing other resources.

Use an actual isolation mechanism when plugins are untrusted.

### 15.2 Exposing the entire application context

Passing a large application object to every plugin creates broad coupling and excessive authority.

Expose only the capabilities the plugin needs.

### 15.3 Confusing registration with dynamic loading

Registering a `Box<dyn ReportPlugin>` does not mean the host loaded an external library.

A plugin can be compiled into the application and still be registered dynamically at runtime.

Be precise about which form of extensibility the system provides.

### 15.4 Assuming Rust trait objects provide a stable ABI

Ordinary Rust trait objects are not a general stable binary plugin contract across independently compiled libraries.

Use a deliberately designed ABI or a different isolation model when runtime binary compatibility is required.

### 15.5 Ignoring plugin lifecycle

Plugins may own threads, connections, or other resources.

Define how they are initialized, stopped, and cleaned up.

### 15.6 Allowing duplicate plugin identifiers

Two plugins claiming the same identifier can create ambiguous dispatch or accidental replacement.

Define duplicate-registration behavior explicitly.

### 15.7 Giving plugins direct access to domain internals

Plugins should use validated host operations rather than mutating domain state directly.

Otherwise, they can bypass invariants and make the application difficult to reason about.

### 15.8 Treating configuration as trust

A configuration file can enable a plugin, but it does not prove that the plugin is safe.

Trust, identity, integrity, permissions, and isolation are separate concerns.

---

## 16. Exercises

### Exercise 1 — Add a new report format

Extend the report registry with a CSV plugin.

Requirements:

- implement `ReportPlugin`;
- use the existing `Report` structure;
- return encoded bytes;
- handle values containing commas and quotes correctly.

### Exercise 2 — Add plugin unloading and resource cleanup

Extend the registry to support disabling and removing a plugin.

Explain:

- what happens to the plugin instance;
- how resources are released;
- whether an explicit shutdown method is needed;
- why dropping an instance is not the same as unloading a native shared library.

### Exercise 3 — Add permissions and version checks

Extend plugin metadata with:

- plugin ID;
- plugin version;
- host API version;
- requested capabilities.

Define a registration policy that rejects incompatible plugins and plugins requesting unauthorized capabilities.

### Exercise 4 — Run plugins in separate processes

Design a process-based plugin system.

Define:

- the communication protocol;
- the message format;
- the response format;
- how the host detects a crashed plugin;
- how timeouts are handled;
- how the plugin process is restarted.

Explain the advantages and disadvantages compared with an in-process trait object.

### Exercise 5 — Compare source plugins and native libraries

Compare a compiled-in Rust plugin with a native shared-library plugin.

Discuss:

- compiler compatibility;
- deployment;
- runtime loading;
- ABI stability;
- ownership;
- failure isolation;
- security.

Explain which approach you would choose for a small Rust application and why.

### Exercise 6 — Design a capability context

A plugin needs to read report data, save generated files, and write logs.

Design a `PluginContext` that exposes only those capabilities.

Explain why passing the application's entire database or configuration object would be a poor boundary.

### Exercise 7 — Protect domain invariants

A payment application allows plugins to add payment providers.

Design an extension interface that allows a plugin to process a payment without allowing it to modify the internal order state directly.

Identify which operations must remain controlled by the host.

### Exercise 8 — Define a plugin lifecycle

Design the lifecycle of a plugin that owns a background worker and a network connection.

Include:

- initialization;
- normal operation;
- cancellation;
- shutdown;
- cleanup failure;
- unexpected termination.

Explain which operations should be explicit and which can rely on Rust's ownership and `Drop`.

---

## Chapter summary

A plugin architecture allows an application to extend its behavior through explicit contracts rather than continually modifying its central implementation.

Rust traits and trait objects provide a convenient way to implement process-local plugin interfaces. A registry can store different implementations behind a shared contract and dispatch requests without depending on concrete plugin types.

However, a plugin architecture involves more than a trait and a registry.

A complete design must consider:

- plugin identity and registration;
- API compatibility;
- permissions and capabilities;
- domain invariants;
- resource ownership and lifecycle;
- failure handling;
- isolation requirements;
- deployment and versioning.

There are several ways to implement plugins. Compiled-in Rust implementations are often the simplest. Native dynamic libraries require an explicitly designed ABI. WebAssembly and separate-process plugins can provide stronger isolation when correctly configured.

The most important distinction is between an interface boundary and a security boundary.

A trait defines how trusted code is expected to interact. A sandbox or operating-system isolation mechanism limits what code can actually access.

**A good plugin architecture extends the host's behavior without surrendering control of the host's invariants, resources, and capabilities.**