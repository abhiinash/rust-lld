# Chapter 42

# Configuration and Extensibility

## Learning objectives
- parse configuration once;
- validate external values into domain types;
- choose feature flags, enums, and plugin registries;
- reload configuration safely;
- avoid runtime configuration for closed variants.

## The server with a string configuration maze

Environment strings become booleans and rates throughout the code. Configuration parsing belongs at startup.

```rust
#[derive(Debug)]
struct Config { port: u16, workers: usize }

impl Config {
    fn from_env() -> Result<Self, &'static str> {
        let port = std::env::var("PORT").unwrap_or_else(|_| "8080".to_owned()).parse().map_err(|_| "invalid port")?;
        let workers = std::env::var("WORKERS").unwrap_or_else(|_| "4".to_owned()).parse().map_err(|_| "invalid workers")?;
        if workers == 0 { Err("workers must be positive") } else { Ok(Self { port, workers }) }
    }
}

fn main() { println!("{:?}", Config::from_env()); }
```

The application receives validated values rather than raw strings.

## Extensibility choices

- Enum for closed build-time modes.
- Trait or registry for runtime plugins.
- Feature flags for staged rollout.
- Configuration objects for deployment behavior.
- Source modules for compile-time variants.

## Exercises
1. Add TLS configuration validation.
2. Define a reload protocol.
3. Implement closed enum feature selection.
4. Separate secret loading from policy.
5. Test invalid and missing environment values.

## Chapter summary

Parse configuration at the boundary and retain domain values. Extensibility mechanisms should match whether variants are open or closed, runtime or compile-time, and in-process or distributed.
