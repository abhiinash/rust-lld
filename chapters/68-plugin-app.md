# Chapter 68

# Case Study: Plugin-Based Application

## Learning objectives
- define plugin capability and lifecycle;
- register plugins safely;
- isolate configuration and resources;
- validate versions and capabilities;
- test plugin unload and failure.

## Plugin contract

```rust
trait TransformPlugin: Send + Sync {
    fn name(&self) -> &str;
    fn transform(&self, input: &str) -> Result<String, &'static str>;
}

struct Registry { plugins: std::collections::HashMap<String, Box<dyn TransformPlugin>> }

impl Registry {
    fn apply(&self, name: &str, input: &str) -> Result<String, &'static str> {
        self.plugins.get(name).ok_or("unknown plugin")?.transform(input)
    }
}
```

## Isolation

In-process plugins require panic boundaries and `Send + Sync` contracts. Separate processes provide stronger resource and crash isolation but require IPC and ownership protocols.

## Lifecycle

Load validates name and version, initialize receives configuration, execute uses capabilities, and unload releases resources.

## Tests

Test duplicate names, unknown plugins, initialization failure, panics, and resource cleanup.

## Summary

The application uses a registry, adapter-like plugin boundary, configuration, and explicit lifecycle. Dynamic native loading should be introduced only after ABI and safety needs are clear.
