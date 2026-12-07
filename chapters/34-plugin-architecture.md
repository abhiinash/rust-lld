# Chapter 34

# Plugin Architectures and Capability Boundaries

## Learning objectives
- define stable plugin capabilities;
- decide between dynamic loading and configuration registration;
- isolate plugin failures and resources;
- prevent plugins from bypassing domain invariants;
- classify ABI and source plugins.

## The report system that needs new formats

A report service starts with text and HTML, then plugin teams need PDF and custom enterprise formats. Plugin loading must not grant arbitrary access to internals.

```rust
#[derive(Debug, Clone)]
struct Report { title: String, rows: Vec<String> }

trait ReportPlugin: Send + Sync {
    fn format_name(&self) -> &str;
    fn render(&self, report: &Report) -> Result<Vec<u8>, &'static str>;
}

struct TextPlugin;
impl ReportPlugin for TextPlugin {
    fn format_name(&self) -> &str { "text" }
    fn render(&self, report: &Report) -> Result<Vec<u8>, &'static str> { Ok(format!("{}\n{}", report.title, report.rows.join("\n")).into_bytes()) }
}

struct PluginRegistry { plugins: std::collections::HashMap<String, Box<dyn ReportPlugin>> }

impl PluginRegistry {
    fn register(&mut self, plugin: Box<dyn ReportPlugin>) { self.plugins.insert(plugin.format_name().to_owned(), plugin); }
    fn render(&self, name: &str, report: &Report) -> Result<Vec<u8>, &'static str> {
        self.plugins.get(name).ok_or("unknown plugin")?.render(report)
    }
}

fn main() {
    let mut registry = PluginRegistry { plugins: std::collections::HashMap::new() };
    registry.register(Box::new(TextPlugin));
    let result = registry.render("text", &Report { title: "Sales".to_owned(), rows: vec!["Ada".to_owned()] }).unwrap();
    println!("{}", String::from_utf8(result).unwrap());
}
```

## Capability boundaries

Plugins receive domain values and use explicit capabilities rather than process-wide state:

```rust
struct PluginContext<'a> { base_directory: &'a str }
```

A plugin's permissions, I/O, cancellation, and resource lifetime must be stated.

## Dynamic loading

Native Rust plugins are not safely represented by one runtime `dlopen` ABI without stability. Cargo workspaces, compiled plugins, scripts, or separate processes are safer depending on isolation needs.

## Exercises
1. Add plugin unload and resource cleanup.
2. Add permission and version checks.
3. Run plugins in separate processes and communicate via messages.
4. Prevent duplicate format names.
5. Compare source plugins and native libraries.

## Chapter summary

Plugins extend behavior behind capability boundaries. Rust trait registries and dynamic trait objects support process-local plugins. Native ABI loading and isolation require additional contracts and often should use separate processes.
