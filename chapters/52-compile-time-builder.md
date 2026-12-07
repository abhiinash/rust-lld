# Chapter 52

# Compile-Time-Validated Builder APIs

## Learning objectives

By the end of this chapter, you should be able to:

- combine the Builder Pattern with the Type-State Pattern;
- represent required construction steps using generic type parameters;
- use marker types and `PhantomData` to track which fields have been supplied;
- allow optional fields and defaults without multiplying type states unnecessarily;
- expose `build()` only when all required fields are present;
- write compile-fail tests to verify that invalid construction sequences are rejected;
- evaluate when compile-time validation improves an API and when runtime validation is more appropriate.

## 1. The problem: a builder that can construct invalid objects

The Builder Pattern makes complex object construction easier to read.

Instead of passing many arguments into one constructor, callers configure an object through a sequence of method calls.

Consider a document that requires a title and a body:

```rust
struct Document {
    title: String,
    body: String,
}
```

A straightforward builder might look like this:

```rust
struct DocumentBuilder {
    title: Option<String>,
    body: Option<String>,
}

impl DocumentBuilder {
    fn new() -> Self {
        Self {
            title: None,
            body: None,
        }
    }

    fn title(mut self, title: impl Into<String>) -> Self {
        self.title = Some(title.into());
        self
    }

    fn body(mut self, body: impl Into<String>) -> Self {
        self.body = Some(body.into());
        self
    }

    fn build(self) -> Result<Document, String> {
        let title = self.title.ok_or("Missing title")?;
        let body = self.body.ok_or("Missing body")?;

        Ok(Document { title, body })
    }
}
```

A caller can write:

```rust
let document = DocumentBuilder::new()
    .title("Rust")
    .body("Design patterns")
    .build();
```

This is convenient, but consider another sequence:

```rust
let result = DocumentBuilder::new()
    .title("Rust")
    .build();
```

The builder exists even though the body is missing. The problem is discovered only when `build()` runs.

Returning `Result` is a perfectly valid solution. Runtime validation is often exactly what an API needs.

However, suppose the API has a strict construction protocol: a document must have a title and a body before it can be built. Could the compiler enforce that requirement?

We can combine the Builder Pattern with the Type-State Pattern to make the answer yes.

## 2. The central idea: represent construction progress as a type

In Chapter 49, we used different types to represent different states of an object.

In Chapter 51, we explored how `PhantomData` can associate a generic type with compile-time information without storing an ordinary value of that type.

We can combine these ideas.

First, define two marker types:

```rust
struct Missing;
struct Present;
```

They represent whether a required field has been supplied.

Now consider a builder with two generic parameters:

```rust
struct DocumentBuilder<TitleState, BodyState> {
    title: Option<String>,
    body: Option<String>,
    state: PhantomData<(TitleState, BodyState)>,
}
```

The generic parameters describe the construction state.

For example:

```rust
DocumentBuilder<Missing, Missing>
```

means neither field has been supplied.

```rust
DocumentBuilder<Present, Missing>
```

means the title exists, but the body is missing.

```rust
DocumentBuilder<Present, Present>
```

means both required fields exist.

The important change is that construction progress is now part of the builder's type.

The compiler can distinguish these states even though they share the same underlying builder structure.

## 3. Implementing the required fields

Let's implement the builder step by step.

### Step 1: Define the document and marker types

```rust
use std::marker::PhantomData;

struct Missing;
struct Present;

struct Document {
    title: String,
    body: String,
}

struct DocumentBuilder<TitleState, BodyState> {
    title: Option<String>,
    body: Option<String>,
    state: PhantomData<(TitleState, BodyState)>,
}
```

The `Option` fields hold the actual data. The phantom marker tracks whether the corresponding required values have been supplied.

The marker types do not need to contain any data.

### Step 2: Allow construction only in the initial state

```rust
impl DocumentBuilder<Missing, Missing> {
    fn new() -> Self {
        Self {
            title: None,
            body: None,
            state: PhantomData,
        }
    }
}
```

The `new()` function is implemented only for:

```rust
DocumentBuilder<Missing, Missing>
```

This establishes the initial construction state.

### Step 3: Change the title state when the title is supplied

```rust
impl<BodyState> DocumentBuilder<Missing, BodyState> {
    fn title(
        self,
        title: impl Into<String>,
    ) -> DocumentBuilder<Present, BodyState> {
        DocumentBuilder {
            title: Some(title.into()),
            body: self.body,
            state: PhantomData,
        }
    }
}
```

The method consumes the original builder and returns a new builder with the title state changed to `Present`.

The body state is preserved.

For example:

```text
DocumentBuilder<Missing, Missing>
                |
                | title(...)
                v
DocumentBuilder<Present, Missing>
```

Notice that the method does not mutate the generic type of the existing builder. Rust values have fixed types. Instead, it consumes one value and creates another value with a different type.

### Step 4: Change the body state

```rust
impl<TitleState> DocumentBuilder<TitleState, Missing> {
    fn body(
        self,
        body: impl Into<String>,
    ) -> DocumentBuilder<TitleState, Present> {
        DocumentBuilder {
            title: self.title,
            body: Some(body.into()),
            state: PhantomData,
        }
    }
}
```

The body method performs the equivalent transition for the second field.

Importantly, both setters can now be called in either order.

```rust
let first = DocumentBuilder::new()
    .title("Rust")
    .body("Design patterns");

let second = DocumentBuilder::new()
    .body("Design patterns")
    .title("Rust");
```

Both expressions produce:

```rust
DocumentBuilder<Present, Present>
```

This is more flexible than an API that forces callers to supply fields in one particular sequence.

### Step 5: Expose `build()` only in the completed state

```rust
impl DocumentBuilder<Present, Present> {
    fn build(self) -> Document {
        Document {
            title: self.title.expect("title state must be Present"),
            body: self.body.expect("body state must be Present"),
        }
    }
}
```

The `build()` method exists only for:

```rust
DocumentBuilder<Present, Present>
```

A builder with a missing title or body does not have access to this method.

The `expect` calls are internal invariant checks. The public API's state transitions establish that both values must exist before `build()` is available. If the builder's implementation is changed later, these checks also prevent an unexpected missing value from silently producing an invalid document.

### Complete implementation

```rust
use std::marker::PhantomData;

struct Missing;
struct Present;

struct Document {
    title: String,
    body: String,
}

struct DocumentBuilder<TitleState, BodyState> {
    title: Option<String>,
    body: Option<String>,
    state: PhantomData<(TitleState, BodyState)>,
}

impl DocumentBuilder<Missing, Missing> {
    fn new() -> Self {
        Self {
            title: None,
            body: None,
            state: PhantomData,
        }
    }
}

impl<BodyState> DocumentBuilder<Missing, BodyState> {
    fn title(
        self,
        title: impl Into<String>,
    ) -> DocumentBuilder<Present, BodyState> {
        DocumentBuilder {
            title: Some(title.into()),
            body: self.body,
            state: PhantomData,
        }
    }
}

impl<TitleState> DocumentBuilder<TitleState, Missing> {
    fn body(
        self,
        body: impl Into<String>,
    ) -> DocumentBuilder<TitleState, Present> {
        DocumentBuilder {
            title: self.title,
            body: Some(body.into()),
            state: PhantomData,
        }
    }
}

impl DocumentBuilder<Present, Present> {
    fn build(self) -> Document {
        Document {
            title: self.title.expect("title must be present"),
            body: self.body.expect("body must be present"),
        }
    }
}

fn main() {
    let document = DocumentBuilder::new()
        .body("Design patterns in Rust")
        .title("Rust")
        .build();

    println!("{}", document.title);
    println!("{}", document.body);
}
```

The builder now enforces the presence of both required fields through its type system.

## 4. What happens when a required field is missing?

Consider:

```rust
let document = DocumentBuilder::new()
    .body("Design patterns")
    .build();
```

After the `body()` call, the builder has this type:

```rust
DocumentBuilder<Missing, Present>
```

But `build()` is implemented only for:

```rust
DocumentBuilder<Present, Present>
```

Therefore, the method call is rejected during compilation.

There is no runtime validation involved in this particular failure. The program cannot be compiled with this invalid construction sequence.

The same applies if both fields are missing or if only the title is supplied.

| Construction state | Result |
|---|---|
| `Missing, Missing` | Cannot build |
| `Present, Missing` | Cannot build |
| `Missing, Present` | Cannot build |
| `Present, Present` | Can build |

This is the main advantage of compile-time validation: the invalid operation is unavailable rather than merely detected later.

## 5. Adding optional fields

Real builders usually contain both required and optional fields.

Suppose our document also supports tags.

A tag is optional. A document without tags is still valid.

We can extend the final structure:

```rust
struct Document {
    title: String,
    body: String,
    tags: Vec<String>,
}
```

Then add a `tags` field to the builder:

```rust
struct DocumentBuilder<TitleState, BodyState> {
    title: Option<String>,
    body: Option<String>,
    tags: Vec<String>,
    state: PhantomData<(TitleState, BodyState)>,
}
```

The constructor supplies the default:

```rust
impl DocumentBuilder<Missing, Missing> {
    fn new() -> Self {
        Self {
            title: None,
            body: None,
            tags: Vec::new(),
            state: PhantomData,
        }
    }
}
```

The tag setter does not change the required-field states:

```rust
impl<T, B> DocumentBuilder<T, B> {
    fn tag(mut self, tag: impl Into<String>) -> Self {
        self.tags.push(tag.into());
        self
    }
}
```

The completed builder transfers the tags into the final document:

```rust
impl DocumentBuilder<Present, Present> {
    fn build(self) -> Document {
        Document {
            title: self.title.expect("title must be present"),
            body: self.body.expect("body must be present"),
            tags: self.tags,
        }
    }
}
```

Now callers can use the optional setter whenever they want:

```rust
let document = DocumentBuilder::new()
    .tag("rust")
    .title("Rust")
    .tag("architecture")
    .body("Design patterns")
    .build();
```

Or they can omit tags entirely:

```rust
let document = DocumentBuilder::new()
    .title("Rust")
    .body("Design patterns")
    .build();
```

Both are valid.

The important design distinction is that optional fields do not need additional type-state parameters when their absence does not make the final object invalid.

This keeps the number of builder states under control.

## 6. Required fields, optional fields, and defaults

A good compile-time builder should distinguish three categories.

### Required fields

These must exist before the final object can be constructed.

Examples:

- document title;
- document body;
- database connection URL;
- required authentication configuration.

These are suitable candidates for type-state tracking.

### Optional fields

These may be omitted without invalidating the final object.

Examples:

- tags;
- description;
- display preferences;
- optional metadata.

These can usually be stored with a default value such as `None`, an empty collection, or a configured default.

### Fields with defaults

Some fields are not required from the caller because the builder already knows a suitable default.

For example:

```rust
struct ServerConfig {
    host: String,
    port: u16,
    timeout_seconds: u64,
}
```

A builder could require `host` but default the port and timeout:

```rust
ServerConfigBuilder::new()
    .host("127.0.0.1")
    .build();
```

The builder might supply a default port and timeout internally.

The distinction is about the validity of the final object, not whether a field exists in its structure.

**Do not create a compile-time state for every field. Track only the conditions that must be satisfied before construction.**

## 7. Public API design and marker visibility

There is an additional concern when building a library rather than a private application component.

Suppose `DocumentBuilder` is public and its generic parameters appear in its public methods. Those marker types are part of the public type signature.

A simplified public API might look like this:

```rust
pub mod builder_state {
    pub struct Missing;
    pub struct Present;
}

pub struct DocumentBuilder<TitleState, BodyState> {
    // Private fields
}
```

The marker types need to be nameable wherever callers interact with the public generic types.

At the same time, the actual fields should generally remain private. If callers could directly construct or modify the internal state, they could bypass the builder's intended transitions.

A public builder should control:

- how construction begins;
- which setters are available;
- which state each setter returns;
- when `build()` becomes available;
- how internal values are transferred into the completed object.

For a library, marker types and state modules should be documented deliberately. A public generic state parameter becomes part of the API's type signatures and can affect how users name, store, and pass builder values.

This is one reason compile-time builders need more design consideration than a simple private builder in an application.

## 8. Compile-fail tests

A compile-time builder is only useful if its restrictions are actually enforced.

Ordinary unit tests can check successful construction, but they cannot directly demonstrate that invalid code fails to compile.

Rust supports compile-fail documentation tests.

For example, a library can document an invalid construction sequence:

```rust
/// This must not compile because the title is missing.
///
/// ```compile_fail
/// use my_library::DocumentBuilder;
///
/// let document = DocumentBuilder::new()
///     .body("Missing title")
///     .build();
/// ```
```

Replace `my_library` with the actual crate name.

The `compile_fail` annotation tells Rust's documentation test system that the example is expected to fail compilation.

This is useful because it makes the API contract visible to readers and checks that the invalid sequence remains rejected.

### Testing successful construction too

Compile-fail tests should not replace ordinary tests.

A complete test strategy should include:

**Successful construction tests**

- all required fields are accepted;
- setters work in supported orders;
- optional fields can be supplied;
- optional fields can be omitted;
- defaults are applied correctly;
- the final object contains the expected values.

**Compile-fail tests**

- building without a title is rejected;
- building without a body is rejected;
- operations unavailable in an incomplete state are rejected.

For larger libraries, the `trybuild` crate is another option. It allows integration tests to compile separate Rust source files and check that selected examples fail compilation.

Compile-time behaviour is part of the API contract, so it deserves explicit testing.

## 9. The state explosion problem

Compile-time validation has a cost.

With two independent required fields, there are four possible combinations:

```text
Missing, Missing
Present, Missing
Missing, Present
Present, Present
```

With three independent required fields, there are eight combinations.

With four, there are sixteen.

In general, if there are \(n\) independent binary state parameters, the theoretical number of combinations is:

\[
2^n
\]

This does not mean you must manually write every possible combination. Generic implementations can handle many transitions, as our setters do.

However, the number of possible types and transitions still grows.

For example, a configuration builder with ten independently tracked required fields could have:

\[
2^{10} = 1024
\]

possible combinations.

That can make the API difficult to understand, document, and maintain.

### How to control the complexity

**1. Track only genuinely required fields.**

Do not track optional fields merely because they exist.

**2. Use defaults.**

If the API can safely supply a value, do not force the caller to provide it.

**3. Group related configuration.**

Instead of tracking many independent low-level values, consider accepting a validated configuration object for a cohesive group of settings.

**4. Consider runtime validation.**

A builder returning `Result<T, E>` can be simpler when there are many conditional requirements.

**5. Use compile-time validation selectively.**

The purpose is to prevent meaningful invalid states, not to turn every configuration choice into a generic parameter.

## 10. Compile-time validation versus runtime validation

Both approaches have legitimate uses.

| Consideration | Compile-time builder | Runtime builder |
|---|---|---|
| Missing required field | Rejected during compilation | Reported by `build()` |
| Construction flexibility | More constrained | More dynamic |
| Generic complexity | Can increase significantly | Usually simpler |
| Error reporting | Compiler diagnostics | Custom error messages |
| Conditional requirements | Can become complicated | Often easier to express |
| Public API complexity | Potentially higher | Often lower |
| Runtime validation | Not needed for tracked presence | Required |

Consider a database configuration builder.

A connection URL may be required, but the valid configuration could also depend on runtime information:

- whether the database server is reachable;
- whether credentials are accepted;
- whether a certificate exists;
- whether the server supports a requested feature.

These conditions cannot generally be guaranteed by the builder's type parameters.

A compile-time builder can enforce that the caller supplied a URL. It cannot prove that the URL identifies a reachable database.

This distinction matters:

**Compile-time validation enforces structural requirements expressible through types. Runtime validation handles values and conditions that can only be evaluated during execution.**

Even a compile-time-validated builder may still need to return `Result` if constructing the final object involves runtime checks.

## 11. When to use compile-time-validated builders

They are especially useful when:

- an object has a small number of mandatory fields;
- construction has a meaningful sequence or protocol;
- missing fields would create invalid objects;
- the API is public and preventing misuse is valuable;
- the required states can be represented without excessive generic complexity.

Examples include:

- protocol configuration;
- request construction;
- database connection setup;
- security-sensitive configuration structures;
- objects that must pass through explicit initialization stages.

They are less attractive when:

- there are many independent optional fields;
- construction rules depend heavily on runtime values;
- the builder is only used internally;
- compiler errors become more difficult than the mistakes they prevent;
- a normal `Result`-returning builder already provides a clear and safe interface.

A design should be judged by the quality of the interface it provides, not by how much of its logic can be moved into the type system.

## 12. Common mistakes

### Mistake 1: Tracking optional fields as required states

This creates unnecessary generic parameters and makes construction harder without improving validity.

### Mistake 2: Allowing `build()` for incomplete states

If the method is implemented for a generic state combination that includes `Missing`, the central guarantee disappears.

### Mistake 3: Supporting only one setter order unnecessarily

If fields are independent, callers should usually be able to provide them in any order. Preserve the other state parameters when each setter changes its own field.

Some APIs genuinely require an ordered sequence, but that should reflect a real protocol rather than an implementation shortcut.

### Mistake 4: Making internal fields public

Public fields allow callers to bypass the transitions and invariants that the builder is meant to enforce.

### Mistake 5: Assuming compile-time validation replaces all runtime validation

The compiler can establish that a required setter was called. It cannot automatically establish that the supplied string is a valid URL or that a remote server is available.

### Mistake 6: Using compile-time states for everything

A type-state builder with too many generic parameters can be more difficult to use than a conventional builder returning `Result`.

The objective is a useful contract, not maximal type-level complexity.

## 13. Exercises

1. **Required author and optional tags:** Extend the document builder to require an author in addition to the title and body. Add optional tags that can be supplied any number of times. Make sure `build()` is available only after all three required fields have been provided.

2. **Prevent premature construction:** Create a builder for a server configuration. Require a host and port before allowing `build()`. Explain which generic state represents each missing or present field.

3. **Compile-fail documentation:** Write compile-fail documentation examples for building without the host and building without the port. Also write a normal successful example.

4. **Runtime versus compile-time validation:** Implement a conventional builder returning `Result` and compare it with a type-state builder. Discuss compiler feedback, API complexity, runtime checks, and flexibility.

5. **State combination analysis:** Design a builder with five required fields and three optional fields. Calculate the number of theoretical combinations if every field is tracked as a binary state. Then redesign it to track only the required fields and explain why this is simpler.

## Chapter summary

Compile-time-validated builders combine the Builder Pattern with type-state and phantom marker types.

Each required field has a compile-time state. Setter methods consume one builder and return another with the appropriate state changed. The final `build()` method is implemented only for the completed state.

This allows the compiler to reject construction sequences that omit required fields.

Optional fields and fields with safe defaults usually do not need their own state parameters. Tracking too many independent states creates complexity, and compile-time validation cannot replace runtime checks for conditions that depend on actual values or external resources.

The strongest builder APIs enforce the requirements that genuinely matter while keeping the construction experience understandable.

**A good builder does more than make construction readable: it makes the valid construction path clear and prevents callers from accidentally bypassing it.**