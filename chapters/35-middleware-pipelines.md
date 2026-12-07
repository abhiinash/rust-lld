# Chapter 35

# Middleware and Pipelines

## Learning objectives
- compose ordered request stages;
- implement context, next, and error phases;
- choose closures, traits, or nested functions;
- preserve cancellation and resource cleanup;
- distinguish middleware from Chain of Responsibility.

## The HTTP request with cross-cutting stages

Requests need tracing, authentication, rate limits, and handler dispatch. Each stage can stop processing or pass it forward.

```rust
#[derive(Debug, Clone)]
struct Request { path: String }

#[derive(Debug)]
struct Response { status: u16 }

trait Middleware { fn handle(&self, request: Request, next: &dyn Fn(Request) -> Response) -> Response; }

struct Logging;
impl Middleware for Logging {
    fn handle(&self, request: Request, next: &dyn Fn(Request) -> Response) -> Response {
        println!("{}", request.path);
        next(request)
    }
}

fn main() {
    let logging = Logging;
    let response = logging.handle(Request { path: "/orders".to_owned() }, &|_| Response { status: 200 });
    assert_eq!(response.status, 200);
}
```

## Middleware outcome types

An error type is more expressive than a status-only response:

```rust
enum PipelineResult<T> { Continue(T), Stop, Failed(&'static str) }
```

Post-processing stages need ownership and `Drop` patterns to release resources even on failure.

## Pipeline composition

Generic pipeline code should express stage order and avoid hiding it behind global registrations:

```rust
fn pipeline(request: Request) -> Response {
    let logging = Logging;
    logging.handle(request, &|request| {
        println!("handling {}", request.path);
        Response { status: 200 }
    })
}
```

## Exercises
1. Add authentication and reject unauthenticated requests.
2. Implement one post-response timing stage.
3. Compare closure and trait middleware.
4. Add cancellation-aware async middleware.
5. Test stage ordering.

## Chapter summary

Pipelines compose ordered stages with explicit pass/stop/error behavior. Rust closures and trait wrappers are sufficient for middleware. Async and I/O pipelines must define cancellation and resource lifetimes explicitly.
