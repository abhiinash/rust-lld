# Chapter 52

# Builder APIs with Compile-Time Validation

## Learning objectives
- combine builder ergonomics with type-state;
- require fields in public API types;
- preserve optional defaults;
- expose a terminal `build` operation;
- use compile-fail tests.

## The required title and body

```rust
use std::marker::PhantomData;

struct Missing; struct Present;
struct DocumentBuilder<T, B> { title: Option<String>, body: Option<String>, state: PhantomData<(T, B)> }

impl DocumentBuilder<Missing, Missing> {
    fn new() -> Self { Self { title: None, body: None, state: PhantomData } }
    fn title(self, title: impl Into<String>) -> DocumentBuilder<Present, Missing> {
        DocumentBuilder { title: Some(title.into()), body: None, state: PhantomData }
    }
}

impl DocumentBuilder<Present, Missing> {
    fn body(self, body: impl Into<String>) -> DocumentBuilder<Present, Present> {
        DocumentBuilder { title: self.title, body: Some(body.into()), state: PhantomData }
    }
}

struct Document { title: String, body: String }
impl DocumentBuilder<Present, Present> {
    fn build(self) -> Document { Document { title: self.title.unwrap(), body: self.body.unwrap() } }
}

fn main() { let document = DocumentBuilder::new().title("Rust").body("Design").build(); println!("{}", document.title); }
```

## Compile-fail tests

Rust libraries can include `compile_fail` doctests:

```rust
/// ```compile_fail
/// let document = DocumentBuilder::new().body("missing title").build();
/// ```
```

This documents the required sequence.

## Exercises
1. Add required author and optional tag fields.
2. Prevent `build()` before all required fields exist.
3. Add compile-fail documentation.
4. Compare runtime and compile-time validation.
5. Explain API usability when state combinations grow.

## Chapter summary

Compile-time builders use type-state and marker types to make required construction sequences impossible to bypass. This is valuable for public protocols but can become combinatorial for many optional fields.
