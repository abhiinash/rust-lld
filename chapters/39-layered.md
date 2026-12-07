# Chapter 39

# Layered Architecture and When It Helps

## Learning objectives
- describe presentation, application, domain, and infrastructure layers;
- enforce dependency direction;
- distinguish strict and pragmatic layering;
- recognize when layers hide coupling;
- choose module boundaries over package rituals.

## The application that reaches SQL from a UI handler

A UI handler queries a database, calculates tax, and mutates state. Presentation, use case, and persistence concerns change together even though they should not.

```rust
mod domain {
    pub fn tax(subtotal: u64) -> u64 { subtotal * 8 / 100 }
}

mod application {
    pub fn checkout(subtotal: u64) -> u64 { super::domain::tax(subtotal) }
}

mod presentation {
    pub fn print_total(subtotal: u64) { println!("{}", super::application::checkout(subtotal)); }
}

fn main() { presentation::print_total(10_000); }
```

## Dependency direction

- presentation depends on application;
- application depends on domain and ports;
- infrastructure implements ports;
- domain depends on no infrastructure.

## Layers can become pass-through

A controller calls a service, calls a repository, returns a DTO, and creates no policy. The layers move code instead of responsibilities. Avoid a layer if no change or architectural boundary is represented.

## Exercises
1. Map an existing project into layers.
2. Find a dependency that crosses from domain to infrastructure.
3. Remove a pass-through service.
4. Explain strict and loose layering trade-offs.
5. Compare modules and folders as boundaries.

## Chapter summary

Layered architecture is useful when dependencies and change axes align by responsibility. It becomes harmful when every operation travels through blank DTO and service layers. Use meaningful boundaries, not a fixed folder count.
