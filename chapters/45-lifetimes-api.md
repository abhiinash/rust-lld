# Chapter 45

# Lifetimes and API Design

## Learning objectives
- explain input, output, and structure lifetimes;
- avoid unnecessary lifetime parameters;
- choose borrowed or owned return values;
- use scoped resources safely;
- expose lifetime contracts clearly.

## The parser that returns a slice

A parser can borrow the input while preserving no allocation:

```rust
fn first_word(input: &str) -> &str { input.split_whitespace().next().unwrap_or("") }

fn main() { let word = first_word("Design systems"); println!("{word}"); }
```

The output lifetime is connected to `input` by elision.

## Returning from a struct

```rust
struct Parsed<'a> { name: &'a str }

impl<'a> Parsed<'a> {
    fn parse(input: &'a str) -> Option<Self> { input.split('=').next().map(|name| Parsed { name }) }
}
```

A public type now promises that `name` remains valid only while input remains valid.

## When to own instead

```rust
fn normalized_name(input: &str) -> String { input.trim().to_ascii_lowercase() }
```

Own if transformation creates a value, the buffer may be reused, or the caller should outlive a short I/O scope.

## Exercises
1. Add two input lifetimes to a parser and explain elision.
2. Convert borrowed parsing to owned domain values.
3. Return an iterator borrowing a collection.
4. Explain a lifetime tied to a database row buffer.
5. Review whether `'static` is used unnecessarily.

## Chapter summary

Lifetimes document which borrowed values depend on which scope. Use elision and structures only where meaningful. Borrow when reading short-lived input; own data that becomes a durable domain value.
