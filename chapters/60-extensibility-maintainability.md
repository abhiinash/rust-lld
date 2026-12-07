# Chapter 60

# Extensibility Under Rust's Constraints

## Learning objectives
- separate open and closed type families;
- combine enums, traits, feature flags, and plugins;
- minimize unsafe and dynamic ABI boundaries;
- document semver and capability limits;
- choose maintainable abstractions over universal frameworks.

## The system with too many extension mechanisms

An application has enums, traits, plugins, macros, and feature flags for every behavior. Adding one format touches configuration, documentation, tests, and runtime loading.

## A decision table

| Change | Mechanism |
|---|---|
| Closed variants | enum and match |
| Runtime implementations | trait object |
| Compile-time implementations | generic parameter |
| Source plugins | Cargo features/workspace crates |
| Native in-process plugins | only with a deliberate stable ABI |
| External plugins | separate process and protocol |

## Maintainability budget

Extensibility costs tests, docs, error handling, security, and lifecycle code. Use open architecture where third parties or independent teams genuinely change implementations.

## Exercises
1. Replace a plugin trait with an enum where variants are closed.
2. Define a stable plugin capability.
3. Add a semver policy.
4. Remove an unused abstraction.
5. Explain one unsafe ABI boundary avoided by a process boundary.

## Chapter summary

Rust provides several extension mechanisms with different costs. Closed enums, generics, trait objects, feature sets, and external protocols solve different problems. Maintainability comes from selecting only as much openness as independent change requires.

## Part VI complete

The final part combines patterns and architecture in realistic systems.
