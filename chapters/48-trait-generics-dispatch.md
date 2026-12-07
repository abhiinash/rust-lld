# Chapter 48

# Trait Objects, Generics, and Dispatch

## Learning objectives
- choose static or dynamic dispatch;
- make trait objects object-safe;
- evaluate allocation and monomorphization;
- use associated types and generic parameters;
- design plugin boundaries.

## Static dispatch

```rust
trait Formatter { fn format(&self, text: &str) -> String; }
struct Plain;
impl Formatter for Plain { fn format(&self, text: &str) -> String { text.to_owned() } }

fn render<F: Formatter>(formatter: &F, text: &str) -> String { formatter.format(text) }
```

Generics can inline and specialize calls. They may increase binary size and type names.

## Dynamic dispatch

```rust
fn render_dyn(formatter: &dyn Formatter, text: &str) -> String { formatter.format(text) }
```

A trait object stores an implementation pointer. `dyn Trait` needs object-safe methods and cannot usually include generic methods.

## Associated types

Associated types keep relationships explicit:

```rust
trait Repository { type Record; fn find(&self, id: u64) -> Option<Self::Record>; }
```

## Selection

- Generics for one concrete graph and performance-sensitive code.
- Trait objects for heterogeneous runtime sets.
- Enums for closed variants.
- Associated types when exact output types belong to implementation.

## Exercises
1. Add object safety to a trait and test a failure.
2. Replace a trait object with a generic formatter.
3. Compare binary size and call behavior conceptually.
4. Use associated types for a repository.
5. Mix static and dynamic dispatch at a plugin boundary.

## Chapter summary

Dispatch and ownership are separate choices. Generics optimize compile-time specialization; trait objects hold heterogeneous implementations. Associated types express implementation-specific relationships without runtime dispatch.
