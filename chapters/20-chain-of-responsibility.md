# Chapter 20

# Chain of Responsibility: Passing a Request Along

## Learning objectives
- model a request that may be handled by several components;
- separate handler selection from handler behavior;
- implement static and dynamic chains in Rust;
- expose “handled,” “rejected,” and “continue” outcomes;
- choose middleware or pipelines when ordering is the real concern.

## The support request with many possible owners

A request passes through authentication, quota checks, policy validation, and domain handling. Any stage may reject it or stop it. A method with nested `if` statements becomes difficult to reorder.

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct Request { token: Option<String>, amount_cents: u64 }

#[derive(Debug, Clone, PartialEq, Eq)]
enum ChainResult { Handled, Continue(Request), Rejected(&'static str) }

trait Handler { fn handle(&self, request: Request) -> ChainResult; }

struct Authentication;
impl Handler for Authentication {
    fn handle(&self, request: Request) -> ChainResult {
        if request.token.is_some() { ChainResult::Continue(request) } else { ChainResult::Rejected("unauthenticated") }
    }
}

struct Limit;
impl Handler for Limit {
    fn handle(&self, request: Request) -> ChainResult {
        if request.amount_cents <= 10_000 { ChainResult::Continue(request) } else { ChainResult::Rejected("limit exceeded") }
    }
}

fn run_chain(handlers: &[&dyn Handler], request: Request) -> ChainResult {
    let mut current = request;
    for handler in handlers {
        match handler.handle(current) {
            ChainResult::Handled => return ChainResult::Handled,
            ChainResult::Continue(request) => current = request,
            rejected @ ChainResult::Rejected(_) => return rejected,
        }
    }
    ChainResult::Continue(current)
}

fn main() {
    let handlers: [&dyn Handler; 2] = [&Authentication, &Limit];
    let result = run_chain(&handlers, Request { token: Some("ok".to_owned()), amount_cents: 500 });
    println!("{:?}", result);
}
```

The enum makes the three outcomes explicit. A handler can stop, pass, or complete.

## Static chain with closures

Closures are a natural Rust representation for a short, local chain:

```rust
fn validate(request: &Request) -> Result<(), &'static str> {
    if request.amount_cents == 0 { Err("zero amount") } else { Ok(()) }
}

fn process(request: &Request) -> Result<(), &'static str> {
    validate(request)?;
    println!("processed {} cents", request.amount_cents);
    Ok(())
}
```

This is often a pipeline of functions, not a Chain of Responsibility object graph.

## Trade-offs

- Trait handlers support runtime lists and plugin stages.
- A `Vec<Box<dyn Handler>>` allocates handlers and uses dynamic dispatch.
- Enums are better for closed stage sequences.
- A chain must define ownership of a consumed request.

## Exercises
1. Add an authorization handler.
2. Distinguish handled and not-handled outcomes.
3. Compare a chain with a typed pipeline.
4. Test ordering and short-circuit behavior.
5. Explain why middleware is often a better term for HTTP requests.

## Chapter summary

Chain of Responsibility distributes handling across ordered components. Rust uses enums, traits, closures, and vectors. The key design is the explicit result: handled, continue, or reject.

## Further reading
- Gang of Four Chain of Responsibility.
- Middleware pipelines in Chapter 35.
