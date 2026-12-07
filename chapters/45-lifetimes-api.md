# Chapter 45

# Lifetimes and API Design

## Learning objectives

By the end of this chapter, you should be able to:

- explain input, output, and structure lifetimes;
- understand what lifetime annotations express and what they do not express;
- apply Rust's lifetime elision rules;
- distinguish relationships between multiple input and output references;
- avoid unnecessary lifetime parameters;
- choose between borrowed and owned return values;
- design structs and methods that hold or return references;
- use scoped resources safely;
- understand how lifetimes affect public API usability;
- recognize when `'static` is appropriate and when it hides a design problem.

## 1. Why do lifetimes exist?

In the previous chapter, we examined ownership as an architectural responsibility.

A component can own a value, borrow it temporarily, modify it through an exclusive reference, or transfer ownership to another component.

But borrowing introduces another question:

**How long is the borrowed value guaranteed to remain valid?**

Consider:

```rust
fn main() {
    let reference;

    {
        let value = String::from("Rust");
        reference = &value;
    }

    println!("{reference}");
}
```

The reference is created while `value` exists inside the inner scope.

However, the inner scope ends before the reference is used.

When the scope ends, `value` is dropped. The reference would therefore point to data that is no longer valid.

Rust rejects this program.

This is the problem lifetimes solve.

Every reference has a lifetime: the period during which that reference is valid to use.

Rust's borrow checker verifies that references do not outlive the data they refer to.

Lifetimes are therefore part of Rust's memory-safety model. They prevent dangling references without requiring a garbage collector to track every borrowed reference at runtime.

### Lifetimes do not keep values alive

A common misunderstanding is that adding a lifetime annotation makes a value live longer.

It does not.

Consider:

```rust
fn get_reference<'a>(value: &'a str) -> &'a str {
    value
}
```

The annotation `'a` does not extend the lifetime of `value`.

It describes a relationship:

- the input reference is valid for some lifetime `'a`;
- the returned reference is valid for that same lifetime.

The caller must still ensure the referenced data remains alive.

**A lifetime annotation describes a validity relationship; it does not create or extend the lifetime of the underlying data.**

This distinction is central to understanding lifetime-heavy APIs.

## 2. The parser that returns a slice

Imagine a parser that receives a string and extracts its first word.

One possible implementation creates a new `String` containing the result.

However, if the parser only needs to identify a portion of the original input, allocating another string may be unnecessary.

Rust's string slices allow a function to return a reference into the original input.

```rust
fn first_word(input: &str) -> &str {
    input
        .split_whitespace()
        .next()
        .unwrap_or("")
}

fn main() {
    let word = first_word("Design systems");
    println!("{word}");
}
```

The function returns a borrowed string slice.

It does not own the text it returns. The returned slice refers to the original input.

This is efficient because the parser does not need to allocate a new string for the result.

But there is an important relationship:

The returned reference cannot remain valid longer than the input it refers to.

We can express this relationship explicitly:

```rust
fn first_word<'a>(input: &'a str) -> &'a str {
    input
        .split_whitespace()
        .next()
        .unwrap_or("")
}
```

Here, `'a` is a lifetime parameter.

It connects the lifetime of the input reference to the lifetime of the returned reference.

The caller may use the returned slice while the borrowed input remains valid.

### Understanding the signature

Consider:

```rust
fn first_word<'a>(input: &'a str) -> &'a str
```

Break it down:

| Part | Meaning |
|---|---|
| `<'a>` | Declares a lifetime parameter |
| `&'a str` | Input reference valid for lifetime `'a` |
| `-> &'a str` | Returned reference has the same lifetime relationship |

The lifetime parameter is generic. The function does not require one specific lifetime. It can work with inputs having different valid lifetimes.

This is important for reusable functions and libraries.

A function should generally express the relationship it needs, rather than impose an unnecessarily restrictive lifetime on its callers.

## 3. Lifetime elision

Writing lifetime annotations everywhere would make Rust APIs unnecessarily difficult to read.

Fortunately, Rust can infer lifetimes in several common situations.

This is called **lifetime elision**.

Return to the original example:

```rust
fn first_word(input: &str) -> &str {
    input
        .split_whitespace()
        .next()
        .unwrap_or("")
}
```

There is no explicit lifetime annotation.

Yet Rust understands the relationship between the input and returned reference.

The compiler applies lifetime elision rules to determine the relationship.

There are three important rules for function and method signatures.

### Rule 1: Each reference input receives its own lifetime

Consider:

```rust
fn inspect(first: &str, second: &str) {
    println!("{first} {second}");
}
```

Conceptually, Rust treats the signature as:

```rust
fn inspect<'a, 'b>(
    first: &'a str,
    second: &'b str,
) {
    println!("{first} {second}");
}
```

Each input reference receives its own lifetime parameter.

The two inputs are not automatically assumed to have the same lifetime.

### Rule 2: One input lifetime is assigned to elided output lifetimes

Consider:

```rust
fn first_word(input: &str) -> &str
```

There is only one input reference.

Rust can therefore infer that the output reference is associated with that input.

Conceptually:

```rust
fn first_word<'a>(input: &'a str) -> &'a str
```

This is why the original parser example does not need explicit annotations.

### Rule 3: Methods use the lifetime of `self` for elided output references

Consider:

```rust
struct Document {
    content: String,
}

impl Document {
    fn content(&self) -> &str {
        &self.content
    }
}
```

The returned string slice refers to data owned by the document.

Because this is a method with a reference to `self`, Rust can associate the returned reference with the lifetime of that borrow.

Conceptually:

```rust
impl Document {
    fn content<'a>(&'a self) -> &'a str {
        &self.content
    }
}
```

The caller cannot retain the returned slice beyond the borrow of the document.

### When elision cannot resolve the relationship

Consider:

```rust
fn choose(first: &str, second: &str) -> &str {
    if first.len() > second.len() {
        first
    } else {
        second
    }
}
```

Which input determines the lifetime of the returned reference?

The compiler cannot infer the intended relationship from the signature.

The output might refer to either input.

We must express the relationship explicitly:

```rust
fn choose<'a>(
    first: &'a str,
    second: &'a str,
) -> &'a str {
    if first.len() > second.len() {
        first
    } else {
        second
    }
}
```

This says that both inputs must be valid for the lifetime `'a`, and the returned reference is valid for that lifetime.

The function does not promise to return a reference that outlives either input.

The important lesson is that lifetime annotations are necessary when the relationship between references cannot be determined by elision.

## 4. Multiple input lifetimes and lifetime relationships

Not every function needs its input references to share one lifetime.

Sometimes two inputs have independent lifetimes, and the output should borrow from only one of them.

Consider:

```rust
fn first_part<'a, 'b>(
    input: &'a str,
    separator: &'b str,
) -> &'a str {
    input
        .split(separator)
        .next()
        .unwrap_or("")
}
```

Here:

- `input` is valid for `'a`;
- `separator` is valid for `'b`;
- the returned slice refers to `input`, so its lifetime is `'a`.

The function does not require the separator to remain alive as long as the returned slice.

The separator is only used during the function call.

This is a more precise API than assigning both inputs the same lifetime.

### Why does this matter?

Imagine a parser that receives:

- a large input buffer;
- a short-lived delimiter;
- a slice into the input buffer as its result.

The parser does not need the delimiter to survive as long as the result.

If both references were unnecessarily assigned the same lifetime, the API could impose a restriction that the actual implementation does not require.

The more precisely a function expresses its borrowing relationships, the easier it becomes to use in larger systems.

### Lifetime parameters are not runtime values

Lifetime parameters look similar to generic type parameters:

```rust
fn process<T>(value: T) {
    // ...
}
```

But they are not runtime values.

A lifetime parameter does not create an object, allocate memory, or introduce a runtime counter.

It exists to describe and verify relationships between references.

This is why lifetime annotations generally have no runtime performance cost.

## 5. Returning from a struct

Functions are not the only places where lifetime relationships matter.

A struct can also contain references.

Consider a parser that extracts a name from an input string.

We might want the resulting structure to borrow that name instead of allocating a new `String`.

```rust
struct Parsed<'a> {
    name: &'a str,
}

impl<'a> Parsed<'a> {
    fn parse(input: &'a str) -> Option<Self> {
        input
            .split('=')
            .next()
            .map(|name| Parsed { name })
    }
}
```

The struct has a lifetime parameter because one of its fields contains a reference.

The lifetime `'a` expresses how long the borrowed name must remain valid.

### Why does the struct need a lifetime parameter?

Consider:

```rust
struct Parsed<'a> {
    name: &'a str,
}
```

The struct does not own the text stored in `name`.

It only holds a reference to text owned somewhere else.

The compiler must therefore ensure that the referenced data remains valid whenever the `Parsed` value is used.

The lifetime parameter communicates this requirement.

A possible use:

```rust
fn main() {
    let input = String::from("name=Abhi");

    let parsed = Parsed::parse(&input).unwrap();

    println!("{}", parsed.name);
}
```

The `input` string remains alive while `parsed` uses its borrowed slice.

If the input were dropped while `parsed` was still being used, the program would be rejected.

### Lifetime parameters are part of the struct's type

These are not the same type:

```rust
Parsed<'a>
Parsed<'b>
```

They are instances of the same generic struct definition with different lifetime parameters.

A lifetime parameter becomes part of the type's borrowing contract.

This matters when structs are returned from functions, stored in other structs, or exposed through public APIs.

## 6. Methods on structs that borrow data

A struct containing references can expose methods that return additional references.

Consider:

```rust
struct Parsed<'a> {
    name: &'a str,
}

impl<'a> Parsed<'a> {
    fn name(&self) -> &str {
        self.name
    }
}
```

The method returns a reference to the same borrowed text.

Its output is tied to the borrow of `self`, not an independent lifetime that allows the caller to ignore the struct.

Conceptually:

```rust
impl<'a> Parsed<'a> {
    fn name<'b>(&'b self) -> &'b str {
        self.name
    }
}
```

The exact relationship is worth understanding.

The struct's field is valid for `'a`, while the method's returned reference is valid for the borrow `'b` of the struct.

The borrow of the struct cannot safely expose its field for longer than the struct itself is borrowed.

In ordinary method signatures, Rust's elision rules make this relationship straightforward.

### Struct lifetime versus method lifetime

These two lifetimes serve different purposes:

- The struct lifetime describes how long the references stored inside the struct must remain valid.
- The method lifetime describes how long a particular borrow of the struct remains valid.

They may be related, but they are not automatically identical.

This distinction becomes particularly important when designing iterators, views, parsers, and data-access APIs.

## 7. When should a type borrow, and when should it own?

Borrowing is efficient, but it is not always the right choice.

Consider:

```rust
fn normalized_name(input: &str) -> String {
    input.trim().to_ascii_lowercase()
}
```

The function accepts borrowed input but returns an owned `String`.

Why?

Because normalization creates a transformed representation.

The returned value should not depend on the original input remaining alive.

The caller can retain the result independently.

Compare the two designs:

| Borrowed result | Owned result |
|---|---|
| `&str` | `String` |
| Refers to existing text | Owns its text |
| Usually avoids allocating a new buffer | May allocate a new buffer |
| Cannot outlive the borrowed input | Can outlive the original input |
| Useful for views and slices | Useful for durable transformed values |

### Borrow when

- the function only needs to expose part of existing data;
- the result can remain tied to the original input;
- the caller benefits from avoiding an allocation;
- the data is temporary and its owner remains available.

### Own when

- the function creates a transformed representation;
- the result must outlive the original input;
- the original input may be reused or dropped;
- the result becomes a durable domain value;
- storing the borrowed value would create an unnecessary lifetime dependency.

Neither choice is universally superior.

A borrowed result can be more efficient but harder to store or move through an application.

An owned result can simplify architecture but may require allocation or copying.

The correct choice depends on the lifetime and ownership requirements of the data.

## 8. The problem of returning references to local data

One of the most common lifetime mistakes is attempting to return a reference to a local variable.

Consider:

```rust
fn create_name() -> &str {
    let name = String::from("Rust");
    &name
}
```

This cannot work.

The `String` is created inside the function.

When the function returns, its local variable is dropped. A reference to that variable would become invalid.

Adding a lifetime annotation does not solve the problem:

```rust
fn create_name<'a>() -> &'a str {
    let name = String::from("Rust");
    &name
}
```

The problem remains.

There is no valid input or external owner that can provide the requested lifetime.

The correct solution is usually to return an owned value:

```rust
fn create_name() -> String {
    String::from("Rust")
}
```

The function transfers ownership to the caller.

This connects directly to Chapter 44: ownership transfer is often the right architectural answer when a result must survive beyond the scope in which it was created.

### A useful question

Whenever you write a function returning a reference, ask:

**Which existing value owns the data being referenced?**

If you cannot identify that owner, your return type probably needs to be redesigned.

## 9. Lifetimes in iterators

Iterators frequently return references to elements stored in a collection.

Consider:

```rust
fn names<'a>(items: &'a [String]) -> impl Iterator<Item = &'a str> {
    items.iter().map(|item| item.as_str())
}
```

The iterator does not own the strings it returns.

It borrows the collection and yields slices into its elements.

The returned iterator therefore carries a lifetime relationship with the collection.

The collection must remain valid while the iterator is used.

Conceptually:

```text
Collection
    |
    | borrowed for lifetime 'a
    v
  Iterator
    |
    v
References to collection elements
```

This is a common design in Rust because iterators can process collections without allocating a separate collection of copied values.

### Why can this become difficult?

Suppose a function returns an iterator, and the caller tries to retain it after dropping the original collection.

That is invalid because the iterator's elements refer to the original collection.

The lifetime relationship prevents this.

### Iterator APIs and usability

Returning an iterator that borrows data can be efficient and expressive.

However, the API must communicate that the iterator is tied to the source collection.

If callers need to retain the results independently, an owned collection may be more suitable.

This distinction appears frequently in database query results, parsers, collections, and streaming APIs.

## 10. Lifetimes and I/O boundaries

Lifetimes become especially important when working with temporary buffers.

Imagine a network service that reads incoming data into a reusable byte buffer.

```text
Socket
   |
   v
Reusable Buffer
   |
   v
Parser
   |
   v
Borrowed Fields
```

The parser might return references to portions of the buffer.

This can be efficient because it avoids copying every field.

But the returned references cannot remain valid after the buffer is overwritten, dropped, or otherwise becomes unavailable.

This creates an important design decision:

Should the parser return borrowed views into the input buffer, or should it produce owned domain values?

### Borrowed parsing

Borrowed parsing is useful when:

- processing is immediate;
- the buffer remains available;
- the caller does not need to retain fields independently;
- allocation avoidance matters.

### Owned parsing

Owned parsing is useful when:

- parsed data must enter a queue;
- records need to outlive the input buffer;
- multiple components need independent access;
- data must be retained for retries or auditing;
- the buffer is reused for the next network read.

Consider a database row buffer.

A database driver may reuse internal memory while fetching the next row. A borrowed value into that buffer cannot safely be retained beyond the buffer's valid borrowing period.

If an application needs to store the row independently, it must obtain owned data or use an API that provides an appropriate owned representation.

This is a practical example of why lifetime choices are architectural decisions, not just compiler annotations.

## 11. Scoped resources and borrowed data

Some resources should only be used inside a particular scope.

For example, a function may open a file, read its contents, parse a borrowed view, and then finish processing before the file-related buffer is released.

A simplified structure:

```text
Open Resource
      |
      v
Read into Buffer
      |
      v
Borrowed Parsing
      |
      v
Finish Processing
      |
      v
Release Resource
```

If a parsed structure borrows directly from the buffer, it must not escape the scope in which that buffer remains valid.

There are two possible approaches:

1. Keep the processing inside the scope and work with borrowed data.
2. Convert the parsed result into owned data before leaving the scope.

The second approach may require allocation, but it makes the result independent of the temporary resource.

This is particularly useful when designing:

- file importers;
- network protocol parsers;
- database adapters;
- memory-mapped file readers;
- streaming data processors.

The key is to decide where the borrowed representation stops and the owned representation begins.

## 12. The `'static` lifetime

Rust has a special lifetime named `'static`.

A reference with the `'static` lifetime is valid for the entire duration of the program.

String literals are a common example:

```rust
let message: &'static str = "Hello, Rust";
```

The string literal is embedded in the program's binary, so its data remains available for the program's lifetime.

However, `'static` does not mean "make this value live forever."

It describes a lifetime requirement.

Consider:

```rust
fn get_message() -> &'static str {
    "Hello"
}
```

This is valid because the returned string literal has static storage duration.

But this is not valid:

```rust
fn get_message() -> &'static str {
    let message = String::from("Hello");
    &message
}
```

The local `String` is still dropped when the function returns.

Annotating its reference as `'static` cannot change that.

### `'static` and owned values

A type containing no non-static borrowed references may satisfy a `'static` bound.

For example:

```rust
String
```

owns its data. It does not contain a reference that expires when some external local variable goes out of scope.

This is why owned values such as `String` can satisfy many APIs requiring `T: 'static`.

It does not mean the `String` itself must remain alive for the entire program.

It means the type does not contain a borrowed reference with a shorter lifetime.

This distinction is especially important when working with threads, asynchronous tasks, and trait objects.

### The danger of using `'static` as a workaround

When Rust reports a lifetime error, developers sometimes try to add `'static` everywhere.

This usually does not solve the underlying design problem.

Ask:

- Is the data genuinely valid for the entire program?
- Is the function returning a reference to locally owned data?
- Should the function return an owned value instead?
- Is a component retaining a borrow for longer than necessary?
- Should the architecture transfer ownership at this boundary?

Use `'static` when the actual data and API contract justify it, not merely because it makes a lifetime error disappear.

## 13. Lifetimes as part of public API design

A public Rust API communicates more than the types of its inputs and outputs.

It also communicates borrowing relationships.

Consider two parser APIs:

```rust
fn parse_view<'a>(input: &'a str) -> Parsed<'a>
```

and:

```rust
fn parse_owned(input: &str) -> ParsedOwned
```

The first API returns a structure that borrows from the input.

The second returns a structure that owns its parsed data.

Both may be reasonable, but they offer different guarantees to callers.

### Borrowed API

Advantages:

- avoids unnecessary allocations;
- can be efficient for large inputs;
- makes temporary views easy to represent.

Disadvantages:

- the caller must retain the input;
- returned data cannot outlive the source;
- storing results may require additional lifetime relationships;
- composition with independently owned components can become more complicated.

### Owned API

Advantages:

- returned data is independent of the original input;
- easier to store and move between components;
- simpler lifetime relationships for callers;
- useful for durable domain objects.

Disadvantages:

- may allocate;
- may duplicate data;
- can increase memory consumption.

### Design APIs around caller needs

A library should not force callers to manage complex lifetime relationships without a genuine benefit.

If the result is naturally a view into existing data, a borrowed API is appropriate.

If the result represents a durable value that should be independently stored, an owned API may be more ergonomic.

Sometimes a library can provide both:

```rust
fn parse_view<'a>(input: &'a str) -> Parsed<'a> {
    // Borrowed representation
    todo!()
}

fn parse_owned(input: &str) -> ParsedOwned {
    // Owned representation
    todo!()
}
```

These are conceptual API signatures; the implementations depend on the actual parser and data model.

Providing both forms can be useful when performance-sensitive callers and application-level callers have different needs.

## 14. Lifetime complexity is an architectural signal

A complicated lifetime signature is not automatically bad.

Some abstractions genuinely require multiple references with distinct relationships.

However, when lifetime parameters spread through many unrelated components, investigate why.

For example:

```text
Application
    |
    v
Service<'a>
    |
    v
Processor<'a>
    |
    v
Repository<'a>
    |
    v
DatabaseView<'a>
```

This may be perfectly valid if all components intentionally borrow from one shared context.

But it may also indicate that data is being borrowed across boundaries where ownership should have changed.

Consider:

- Does each component actually need to retain the reference?
- Could the component receive an owned value instead?
- Could it borrow only during one operation?
- Is the borrowed representation being stored unnecessarily?
- Is a temporary buffer being used as long-lived domain state?

Do not redesign a system merely because it contains lifetime parameters.

Instead, use lifetime complexity as a reason to examine the ownership relationships.

This connects directly to Chapter 44.

**Lifetimes describe how long borrowing relationships remain valid. Ownership determines which component is responsible for the underlying value.**

Both must be designed together.

## 15. Common mistakes

### Mistake 1: Believing lifetime annotations extend object lifetimes

They do not.

They describe relationships between references. The underlying owner still determines when the data is destroyed.

### Mistake 2: Assigning the same lifetime to unrelated references

Two inputs do not automatically need to share a lifetime.

Use separate parameters when their validity requirements are independent.

### Mistake 3: Returning references to local variables

A local value is dropped when its scope ends.

Return an owned value when the result must survive beyond that scope.

### Mistake 4: Adding unnecessary lifetime parameters

Lifetime elision handles common patterns.

Explicit annotations should clarify relationships that cannot be inferred, not make every function signature more complicated.

### Mistake 5: Using `'static` to silence compiler errors

A `'static` requirement must be justified by the actual data.

It cannot make a temporary local variable live forever.

### Mistake 6: Storing borrowed data when owned data is more appropriate

A parser result that needs to enter a queue, survive a buffer reuse, or be retained independently may be better represented as an owned type.

### Mistake 7: Assuming borrowed APIs are always faster overall

Borrowing can avoid allocations, but it can also impose lifetime restrictions that complicate the surrounding system.

The total design cost matters, not only the allocation count.

## 16. Exercises

### Exercise 1 — Add two input lifetimes to a parser

Write a parser that accepts:

- an input string;
- a delimiter string.

Return a slice of the input before the delimiter.

Use two independent lifetime parameters.

Explain why the returned slice needs the input lifetime but does not need the delimiter lifetime.

Then compare the explicit signature with what lifetime elision can and cannot infer.

### Exercise 2 — Convert borrowed parsing to owned domain values

Start with a parser that returns a structure containing borrowed string slices.

Redesign it to return a structure containing owned `String` values.

Explain:

- which allocations are introduced;
- how the caller's lifetime requirements change;
- when the owned representation is more useful;
- when the borrowed representation is still preferable.

### Exercise 3 — Return an iterator borrowing a collection

Write a function that accepts a slice of strings and returns an iterator over their string slices.

Explain why the iterator must be tied to the collection's lifetime.

Then describe what happens if the collection is dropped before the iterator is consumed.

### Exercise 4 — Explain a lifetime tied to a database row buffer

Imagine a database driver that reuses an internal row buffer.

A query API returns borrowed string slices into that buffer.

Explain why retaining those slices after the next row is fetched may be invalid.

Describe how an owned row representation changes the design.

### Exercise 5 — Review whether `'static` is used unnecessarily

Find or design an API that requires a `'static` reference.

Explain whether the data genuinely needs to remain valid for the entire program.

Then consider whether:

- an owned `String` would be sufficient;
- a shorter borrowed lifetime would be more accurate;
- the API is unnecessarily restrictive.

### Exercise 6 — Design a borrowed parser and an owned parser

Create two API designs for the same input format:

1. One returns a borrowed view into the original input.
2. One returns an independently owned domain representation.

Compare their usability in a synchronous request handler and a background job queue.

Explain which design fits each situation and why.

### Exercise 7 — Diagnose lifetime complexity

Design a small application in which a lifetime parameter appears in several layers of the architecture.

Identify whether those relationships are genuinely required.

Redesign one boundary so that ownership transfers instead of a reference being retained.

Explain what lifetime complexity disappears and what allocation or ownership cost may be introduced.

## Chapter summary

Lifetimes describe how long references remain valid and how borrowing relationships are connected.

Every reference has a lifetime, but Rust can infer many common relationships through lifetime elision.

Explicit lifetime parameters become necessary when a function or structure must communicate relationships that cannot be inferred automatically.

A struct containing references needs lifetime parameters because its fields borrow data owned elsewhere. Methods can return references tied to the borrow of `self`, and iterators can yield references tied to the collection they traverse.

Borrowed results are useful when exposing existing data without allocation. Owned results are more appropriate when transformed data must outlive its input, survive a temporary I/O scope, or move independently through an application.

The `'static` lifetime describes references valid for the entire program. It should not be used as a general workaround for borrowing errors.

For public APIs, lifetime relationships are part of the contract. A well-designed API should expose only the borrowing restrictions that its implementation and intended behavior actually require.

The central principle is:

**Use lifetimes to express real borrowing relationships, and use ownership when data must become independent of its original source.**

### Connection to the next chapter

Chapter 44 examined ownership transfer as an architectural decision.

Chapter 45 examined the validity of references and the lifetime relationships that public APIs expose.

But sometimes transferring ownership is not appropriate because multiple components genuinely need to keep the same resource alive.

Chapter 46, *Shared Ownership and Interior Mutability*, explores that problem through `Rc`, `Arc`, `RefCell`, `Mutex`, and `RwLock`.