# Chapter 22

# Interpreter: Representing a Small Language

## Learning objectives
- recognize when a small domain language is a data model;
- build recursive expression trees;
- evaluate expressions or translate them;
- distinguish interpreter from general parsing;
- use enums for closed grammar nodes.

## The pricing rule language

Promotions need expressions such as `(subtotal >= 10000 AND city = "X") OR member`. The expression is recursive and may be evaluated repeatedly.

```rust
#[derive(Debug, Clone)]
enum Expr {
    True,
    GreaterThan(u64, u64),
    And(Box<Expr>, Box<Expr>),
    Or(Box<Expr>, Box<Expr>),
}

impl Expr {
    fn eval(&self) -> bool {
        match self {
            Expr::True => true,
            Expr::GreaterThan(left, right) => left >= right,
            Expr::And(left, right) => left.eval() && right.eval(),
            Expr::Or(left, right) => left.eval() || right.eval(),
        }
    }
}

fn main() {
    let rule = Expr::And(
        Box::new(Expr::GreaterThan(12_000, 10_000)),
        Box::new(Expr::Or(Box::new(Expr::True), Box::new(Expr::GreaterThan(1, 2)))),
    );
    assert!(rule.eval());
}
```

The enum is the abstract syntax tree. Recursive nodes are boxed.

## Parsing versus interpreting

Parsing converts text into an AST. Interpretation evaluates or transforms the AST. Keeping those phases separate prevents parser errors from leaking into evaluation.

```rust
#[derive(Debug)]
enum ParseError { MissingToken }

fn parse_rule(_text: &str) -> Result<Expr, ParseError> { Ok(Expr::True) }

fn main() { println!("{:?}", parse_rule("true").unwrap().eval()); }
```

## External versus internal representations

An enum is appropriate for a closed, trusted grammar. A full configuration language may need a parser library, schema validation, sandboxing, and resource limits.

## Trade-offs

- Enums make grammar variants exhaustive.
- `Box<Expr>` is required for recursive size.
- Deep expressions need stack protection or iterative traversal.
- Visitor or transform passes can separate operations from node types.

## Exercises
1. Add `Not` and `Equals` expressions.
2. Add a compile phase that validates identifiers.
3. Parse a small arithmetic grammar.
4. Explain resource limits for external expressions.
5. Compare AST evaluation and bytecode interpretation.

## Chapter summary

Interpreter is useful for small, composable language structures. Rust enums and recursive boxed variants represent AST nodes naturally. Keep parsing, validation, and evaluation separate for maintainability.

## Further reading
- Gang of Four Interpreter.
- Visitor and Interpreter relationships in Chapter 30.
