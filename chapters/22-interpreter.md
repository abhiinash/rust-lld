# Chapter 22

# Interpreter: Representing a Small Language

## Learning objectives

By the end of this chapter, you should be able to:

- Recognise when a domain-specific language can simplify a complicated set of rules.
- Represent a language using an abstract syntax tree (AST).
- Model recursive grammar structures using Rust enums and indirection.
- Evaluate expressions recursively.
- Separate parsing, validation, and interpretation.
- Understand the relationship between grammar, syntax trees, and evaluation.
- Use environments to resolve identifiers during interpretation.
- Recognise short-circuit evaluation and its consequences.
- Understand when a small custom interpreter is appropriate and when an established parser or scripting engine is preferable.
- Identify resource and security concerns when interpreting externally supplied expressions.

## 1. The problem: rules becoming a language

Imagine an application that manages discounts for an online store.

Initially, the business has a simple rule:

> Give a discount when the purchase total is at least ₹1,000.

This can be represented with an ordinary conditional:

```rust
if subtotal >= 100_000 {
    apply_discount();
}
```

The amount is expressed in paise.

Now the business introduces more conditions:

- The customer must be a member.
- The order must exceed a minimum value.
- Some cities receive a regional discount.
- Certain promotions are valid only during specific periods.
- A customer may qualify through either membership or a special campaign.

The rules might become:

```text
(subtotal >= 100000 AND member)
OR
(city = "Ludhiana" AND campaign_active)
```

We could keep adding nested `if` statements, but the application is starting to describe a small language.

Consider what happens when business rules change frequently. Developers would have to modify and redeploy application code whenever someone changes a promotion.

What if the rules could instead be represented as data?

For example:

```text
subtotal >= 100000 AND member
```

The application could read this expression, understand its structure, and evaluate it against an order.

That is the design pressure behind the Interpreter pattern.

## 2. What is the Interpreter pattern?

Interpreter is a behavioural design pattern in which a language's expressions are represented as structured objects or values and evaluated according to defined rules.

A language has a vocabulary, a grammar, and a meaning.

For example:

```text
subtotal >= 100000 AND member
```

contains:

- Identifiers: `subtotal`, `member`
- A comparison operator: `>=`
- A numeric literal: `100000`
- A logical operator: `AND`

The interpreter gives these components meaning.

Conceptually:

```text
Expression
    |
    v
Parse into structured representation
    |
    v
Validate the expression
    |
    v
Interpret / Evaluate
    |
    v
Result
```

The key idea is that the application does not need a separate hard-coded function for every possible combination of rules.

Instead, it defines the language once and evaluates different expressions using the same interpreter.

### A small language versus a general-purpose language

A domain-specific language (DSL) is designed for a particular domain or purpose.

Examples include:

- Pricing rules.
- Access-control policies.
- Configuration expressions.
- Search filters.
- Mathematical expressions.
- Workflow conditions.

A pricing language does not need to support everything a programming language supports. It may only need comparisons, logical operators, literals, and a few identifiers.

That limited scope is an advantage. A smaller language is easier to understand, validate, and secure.

## 3. Representing expressions with an enum

Let's start with a small expression language.

```rust
#[derive(Debug, Clone)]
enum Expr {
    True,

    GreaterThan(u64, u64),

    And(Box<Expr>, Box<Expr>),

    Or(Box<Expr>, Box<Expr>),
}
```

There are four expression variants:

- `True` represents a condition that is always true.
- `GreaterThan` compares two numeric values.
- `And` combines two expressions.
- `Or` combines two expressions.

The interesting variants are `And` and `Or`.

Each contains two more expressions.

This makes the expression structure recursive.

For example:

```text
       AND
      /   \
    TRUE   OR
          /  \
       TRUE  FALSE
```

The structure is a tree.

Each node represents an expression, and the children represent the expressions on which it depends.

### Why use `Box<Expr>`?

A recursive type cannot directly contain itself by value without creating an infinitely sized type.

Consider:

```rust
enum Expr {
    And(Expr, Expr),
}
```

To determine the size of `Expr`, Rust would need to determine the size of its `And` variant. That variant contains two more `Expr` values, each of which could contain another `And`, and so on.

The size would have no finite definition.

`Box<Expr>` solves this by storing the recursive value behind a pointer.

The enum itself has a finite, known size. The recursively nested expressions are allocated separately.

This is one of the common uses of indirection in recursive Rust data structures.

The same principle appears in linked lists, trees, syntax representations, and other recursive structures.

## 4. Evaluating the expression tree

We can give each expression a meaning by implementing an `eval` method.

```rust
impl Expr {
    fn eval(&self) -> bool {
        match self {
            Expr::True => true,

            Expr::GreaterThan(left, right) => {
                left >= right
            }

            Expr::And(left, right) => {
                left.eval() && right.eval()
            }

            Expr::Or(left, right) => {
                left.eval() || right.eval()
            }
        }
    }
}
```

The interpreter recursively evaluates the expression.

Let's examine each case.

### `True`

```rust
Expr::True => true
```

This expression always evaluates to true.

### `GreaterThan`

```rust
Expr::GreaterThan(left, right) => {
    left >= right
}
```

This compares two values.

The original chapter calls this variant `GreaterThan`, although the implementation uses greater-than-or-equal-to semantics. A more precise name would be `GreaterThanOrEqual`.

### `And`

```rust
Expr::And(left, right) => {
    left.eval() && right.eval()
}
```

Both expressions must evaluate to true.

The `&&` operator uses short-circuit evaluation. If the left expression evaluates to false, Rust does not evaluate the right expression.

### `Or`

```rust
Expr::Or(left, right) => {
    left.eval() || right.eval()
}
```

At least one expression must evaluate to true.

The `||` operator also short-circuits. If the left expression evaluates to true, the right expression is not evaluated.

Short-circuit behaviour is not merely an optimisation. It can be part of the language's semantics.

## 5. Constructing an expression tree

Let's construct a rule:

```text
12,000 >= 10,000 AND (true OR 1 >= 2)
```

In Rust:

```rust
let rule = Expr::And(
    Box::new(
        Expr::GreaterThan(12_000, 10_000)
    ),
    Box::new(
        Expr::Or(
            Box::new(Expr::True),
            Box::new(
                Expr::GreaterThan(1, 2)
            ),
        )
    ),
);

assert!(rule.eval());
```

The interpreter evaluates the expression recursively.

1. It reaches the outer `And`.
2. It evaluates the left comparison.
3. The comparison is true.
4. It evaluates the right `Or`.
5. The first expression inside `Or` is `True`.
6. Because the left side of `Or` is true, the second comparison is skipped.
7. Both sides of the outer `And` are true.

The entire expression evaluates to true.

This is a small interpreter, even though we have not implemented a parser.

We have constructed the syntax tree directly in Rust.

That distinction will become important.

## 6. Abstract Syntax Trees

The recursive structure we just created is an Abstract Syntax Tree, commonly abbreviated as AST.

An AST represents the logical structure of a program or expression without retaining every detail of its original textual representation.

Consider:

```text
10 + 5 * 2
```

A parser should understand that multiplication has higher precedence than addition.

The AST would look like:

```text
       Add
      /   \
    10    Multiply
          /      \
         5        2
```

The tree represents:

```text
10 + (5 * 2)
```

It does not represent:

```text
(10 + 5) * 2
```

The tree structure makes the intended grouping explicit.

An AST is useful because later operations no longer need to repeatedly inspect raw text.

Instead, they work with structured nodes.

### AST versus source text

Consider these two expressions:

```text
10 + 5
```

and:

```text
10+5
```

They have different formatting but the same essential structure.

Both can produce an AST equivalent to:

```text
Add(10, 5)
```

Whitespace, formatting, and some other textual details may be discarded during parsing.

That is why the tree is called *abstract*.

A concrete syntax tree may preserve more of the original syntax, including punctuation and formatting details. An AST focuses on the structure needed for later processing.

## 7. A more realistic pricing language

The earlier example compares fixed numeric values. A real pricing system needs to resolve identifiers from an order or customer.

Let's expand the language.

We want to support:

```text
subtotal >= 100000 AND member
```

The expression contains:

- A numeric comparison.
- A boolean identifier.
- A logical operator.

We can model it as:

```rust
#[derive(Debug, Clone)]
enum Expr {
    Bool(bool),

    Number(u64),

    Variable(String),

    GreaterThanOrEqual(
        Box<Expr>,
        Box<Expr>,
    ),

    And(Box<Expr>, Box<Expr>),

    Or(Box<Expr>, Box<Expr>),
}
```

Now expressions can contain literals and identifiers.

But we need a way to resolve identifiers such as `subtotal` and `member`.

That is the job of an environment.

### The evaluation environment

An environment stores the values associated with identifiers.

For this example:

```rust
use std::collections::HashMap;

#[derive(Debug, Clone)]
enum Value {
    Bool(bool),
    Number(u64),
}

type Environment = HashMap<String, Value>;
```

We can create an environment:

```rust
let mut environment = Environment::new();

environment.insert(
    "subtotal".to_owned(),
    Value::Number(120_000),
);

environment.insert(
    "member".to_owned(),
    Value::Bool(true),
);
```

The expression no longer needs to contain the actual customer data.

It contains identifiers. The environment provides their values during evaluation.

This separation is useful because the same expression can be evaluated against different orders.

### Evaluating values

Let's define an error type:

```rust
#[derive(Debug, PartialEq, Eq)]
enum EvalError {
    UnknownVariable(String),
    TypeMismatch,
}
```

The evaluator now returns a `Result`:

```rust
impl Expr {
    fn evaluate(
        &self,
        environment: &Environment,
    ) -> Result<Value, EvalError> {
        match self {
            Expr::Bool(value) => {
                Ok(Value::Bool(*value))
            }

            Expr::Number(value) => {
                Ok(Value::Number(*value))
            }

            Expr::Variable(name) => {
                environment
                    .get(name)
                    .cloned()
                    .ok_or_else(|| {
                        EvalError::UnknownVariable(name.clone())
                    })
            }

            Expr::GreaterThanOrEqual(left, right) => {
                let left = left.evaluate(environment)?;
                let right = right.evaluate(environment)?;

                match (left, right) {
                    (
                        Value::Number(left),
                        Value::Number(right),
                    ) => {
                        Ok(Value::Bool(left >= right))
                    }

                    _ => Err(EvalError::TypeMismatch),
                }
            }

            Expr::And(left, right) => {
                let left = left.evaluate(environment)?;

                match left {
                    Value::Bool(false) => {
                        Ok(Value::Bool(false))
                    }

                    Value::Bool(true) => {
                        match right.evaluate(environment)? {
                            Value::Bool(value) => {
                                Ok(Value::Bool(value))
                            }

                            _ => Err(EvalError::TypeMismatch),
                        }
                    }

                    _ => Err(EvalError::TypeMismatch),
                }
            }

            Expr::Or(left, right) => {
                let left = left.evaluate(environment)?;

                match left {
                    Value::Bool(true) => {
                        Ok(Value::Bool(true))
                    }

                    Value::Bool(false) => {
                        match right.evaluate(environment)? {
                            Value::Bool(value) => {
                                Ok(Value::Bool(value))
                            }

                            _ => Err(EvalError::TypeMismatch),
                        }
                    }

                    _ => Err(EvalError::TypeMismatch),
                }
            }
        }
    }
}
```

This evaluator is more expressive than the first one.

It can resolve identifiers, detect missing values, and reject invalid operations.

It also implements short-circuit behaviour explicitly.

For example, if the left side of `And` evaluates to false, the right side is not evaluated.

That matters if the right side contains an identifier that does not exist. Under these semantics, the expression can still evaluate to false without resolving that identifier.

A language must decide whether it wants short-circuit evaluation or eager evaluation. The choice affects both performance and observable behaviour.

### A complete expression

We can construct the expression:

```text
subtotal >= 100000 AND member
```

as:

```rust
let rule = Expr::And(
    Box::new(
        Expr::GreaterThanOrEqual(
            Box::new(
                Expr::Variable("subtotal".to_owned())
            ),
            Box::new(
                Expr::Number(100_000)
            ),
        )
    ),
    Box::new(
        Expr::Variable("member".to_owned())
    ),
);
```

And evaluate it:

```rust
let result = rule.evaluate(&environment);

assert!(matches!(
    result,
    Ok(Value::Bool(true))
));
```

The same rule can be reused with a different environment.

That is one of the main advantages of separating expression structure from the data against which it is evaluated.

## 8. Parsing versus interpreting

So far, we have constructed expressions directly using Rust values.

But a user or administrator would probably prefer to write:

```text
subtotal >= 100000 AND member
```

rather than manually constructing nested enums.

We need a parser.

Parsing and interpreting are different operations.

### Parsing

Parsing converts source text into a structured representation.

```text
"subtotal >= 100000 AND member"
                  |
                  v
                 AST
```

### Interpreting

Interpreting evaluates or transforms the structured representation.

```text
                 AST
                  |
                  v
              Evaluation
                  |
                  v
                Result
```

These phases should remain separate.

A parser should be concerned with whether the input follows the language's grammar.

An interpreter should be concerned with the meaning of a valid expression.

Mixing these responsibilities makes both components harder to understand and test.

### Parse errors and evaluation errors

Consider:

```text
subtotal >= AND member
```

This is a syntax error. The expression is not grammatically valid.

Now consider:

```text
unknown_value >= 100000
```

This may be syntactically valid, but evaluation can fail because the environment does not contain `unknown_value`.

These are different error categories.

A parser might return:

```rust
enum ParseError {
    UnexpectedToken,
    MissingExpression,
    UnexpectedEnd,
}
```

The evaluator might return:

```rust
enum EvalError {
    UnknownVariable(String),
    TypeMismatch,
}
```

Keeping them separate gives the application more precise error handling.

## 9. Understanding grammar

A grammar describes which expressions belong to a language.

For our small pricing language, we might define:

```text
expression  = or_expression

or_expression =
    and_expression ("OR" and_expression)*

and_expression =
    comparison ("AND" comparison)*

comparison =
    primary (">=" primary)?

primary =
    NUMBER
    | IDENTIFIER
    | "true"
    | "false"
    | "(" expression ")"
```

This grammar defines:

- Numeric values.
- Boolean values.
- Identifiers.
- Comparisons.
- Logical operators.
- Parenthesised expressions.

It also defines operator precedence.

`AND` binds more tightly than `OR`.

For example:

```text
a OR b AND c
```

is interpreted as:

```text
a OR (b AND c)
```

The grammar is not merely documentation. It determines how the parser constructs the AST.

### Why precedence matters

Consider:

```text
true OR false AND false
```

If `AND` has higher precedence, the expression becomes:

```text
true OR (false AND false)
```

The result is true.

If the expression were grouped differently:

```text
(true OR false) AND false
```

the result would be false.

The same tokens can produce different meanings depending on the grammar.

That is why parsing cannot simply evaluate operators from left to right without a defined precedence rule.

## 10. A small recursive-descent parser

A recursive-descent parser is a parsing technique in which grammar rules are implemented as functions.

Each function parses one grammatical level.

For example:

```text
parse_expression()
    |
    v
parse_or()
    |
    v
parse_and()
    |
    v
parse_comparison()
    |
    v
parse_primary()
```

This mirrors the grammar.

The parser moves through tokens and constructs AST nodes.

A simplified parser structure might look like:

```rust
struct Parser {
    tokens: Vec<Token>,
    position: usize,
}
```

The parser keeps track of the token sequence and its current position.

A parsing function might have this general shape:

```rust
impl Parser {
    fn parse_expression(
        &mut self,
    ) -> Result<Expr, ParseError> {
        self.parse_or()
    }
}
```

The `parse_or` function would parse an `and_expression`, then consume any following `OR` operators and construct `Expr::Or` nodes.

Similarly, `parse_and` would parse comparisons and combine them using `Expr::And`.

`parse_primary` would handle literals, identifiers, and parenthesised expressions.

This is a natural fit for a small language because the grammar and implementation remain closely related.

### Why not write the parser immediately?

A parser is a separate component with its own responsibilities.

It needs to handle:

- Tokenisation.
- Unexpected characters.
- Missing expressions.
- Unclosed parentheses.
- Operator precedence.
- Invalid token sequences.
- Input length limits.

For a tiny language, implementing a recursive-descent parser is manageable.

For a larger language, a dedicated parser library may be more appropriate.

The important architectural point is that the interpreter should not need to understand raw source text. It should receive a validated expression tree.

## 11. Parsing, validation, and evaluation are three different phases

A useful interpreter architecture separates three concerns.

<text>**Phase 1 — Parsing**</text>

Convert source text into a syntax tree.

```text
subtotal >= 100000 AND member
                  |
                  v
                 AST
```

The parser checks grammatical correctness.

<text>**Phase 2 — Validation**</text>

Check whether the expression is meaningful within the language or application.

For example:

- Does `subtotal` exist?
- Is `member` a boolean?
- Is `>=` being applied to numeric values?
- Is the expression allowed to access the requested fields?

A syntactically valid expression can still be semantically invalid.

For example:

```text
member >= 100000
```

The grammar might allow a comparison between two primary expressions, but the application should reject a comparison between a boolean and a number.

<text>**Phase 3 — Evaluation**</text>

Execute the validated expression against an environment.

```text
AST + Environment
        |
        v
    Interpreter
        |
        v
      Result
```

Keeping these phases separate provides several benefits:

- Syntax errors are reported before evaluation.
- Invalid identifiers can be detected early.
- Type checking can happen once rather than repeatedly.
- The evaluator can operate on a smaller set of valid expressions.
- Different evaluation environments can reuse the same AST.

For a small language, validation may be combined with evaluation initially. As the language grows, separating it becomes increasingly valuable.

## 12. Interpreter versus compiler

An interpreter evaluates a representation directly.

A compiler transforms a representation into another form that can be executed or processed later.

The distinction is not always absolute. A system can combine both approaches.

For example, a pricing language might initially evaluate an AST directly:

```text
Source -> AST -> Evaluate
```

As the language grows, the application might introduce a compilation step:

```text
Source -> AST -> Validate -> Compiled Form -> Execute
```

A compiled representation could use:

- Bytecode.
- A compact instruction sequence.
- A decision tree.
- A specialised function representation.

For example, an expression:

```text
subtotal >= 100000 AND member
```

could become a sequence of instructions:

```text
LOAD subtotal
PUSH 100000
GREATER_OR_EQUAL
LOAD member
AND
RETURN
```

A virtual machine could execute those instructions.

This is more complicated than direct AST evaluation, but it may be useful when expressions are evaluated very frequently.

The decision depends on performance requirements and language complexity.

Do not build a compiler or virtual machine simply because the system contains a few conditional rules.

## 13. External versus internal representations

A language can be represented in different ways.

### Internal representation

The AST is constructed directly by application code.

```rust
let rule = Expr::And(
    Box::new(Expr::Bool(true)),
    Box::new(Expr::Bool(false)),
);
```

This is appropriate when the application itself defines the expressions.

The compiler helps ensure that only known expression variants are constructed.

### External representation

The AST is created from data supplied outside the application.

For example:

```text
subtotal >= 100000 AND member
```

The input might come from:

- A configuration file.
- An administrator interface.
- A database.
- An API request.
- A user-defined policy.

External expressions require additional validation and security considerations.

Never assume that an expression is safe simply because it was parsed successfully.

A valid expression can still be expensive, access data it should not access, or trigger operations that the caller is not authorised to perform.

## 14. Security and resource limits

A small interpreter can become a security boundary if users are allowed to submit expressions.

Consider an expression with thousands of nested parentheses:

```text
((((((((((((true))))))))))))
```

Or a deeply nested AST:

```text
AND(
    true,
    AND(
        true,
        AND(
            true,
            ...
        )
    )
)
```

A recursive evaluator may consume significant stack space.

An attacker could deliberately submit extremely deep expressions to exhaust resources.

Other concerns include:

- Extremely long input strings.
- Excessive numbers of AST nodes.
- Expensive operations.
- Unbounded recursion.
- Large intermediate values.
- Expensive regular expressions.
- Unauthorised access to environment variables or application data.

A production interpreter should consider limits such as:

| Resource | Possible control |
|---|---|
| Input length | Maximum source size |
| AST size | Maximum node count |
| Nesting depth | Maximum expression depth |
| Evaluation work | Instruction or operation budget |
| Runtime | Evaluation timeout or cancellation |
| Environment access | Explicitly permitted identifiers |
| External operations | Restricted capabilities |

A language should expose only the capabilities its users actually need.

For example, a pricing language probably does not need filesystem access, network access, or arbitrary function execution.

A small expression evaluator should remain small.

## 15. Visitor and Interpreter

The Interpreter pattern represents and evaluates expressions.

Visitor, covered in Chapter 30, is another pattern that frequently appears alongside AST structures.

Imagine the AST supports several operations:

- Evaluation.
- Pretty-printing.
- Optimisation.
- Static analysis.
- Serialisation.

One approach is to place every operation directly inside the expression type.

As the number of operations grows, the enum implementation can become large.

Another approach is to separate operations from the AST representation.

Visitor is one way to do this.

The distinction is:

- **Interpreter** focuses on giving expressions meaning.
- **Visitor** focuses on adding operations over a structured object hierarchy.

They are not competing solutions in every situation. A language implementation may use an interpreter to evaluate an AST and visitors to perform analysis or transformations on that same AST.

## 16. Trade-offs

### Advantages

**Structured representation**

Expressions become data rather than arbitrary strings.

**Composability**

Small expressions can be combined into larger expressions.

**Separation of concerns**

Parsing, validation, and evaluation can be implemented independently.

**Extensibility within the grammar**

New operators and expression types can be introduced as the language evolves.

**Reusability**

The same expression can be evaluated against multiple environments.

### Disadvantages

**Grammar maintenance**

As the language grows, parsing and precedence rules become more complicated.

**Recursive structures**

Recursive ASTs require indirection in Rust and may introduce stack-depth concerns.

**Type and semantic validation**

A syntactically valid expression may still be meaningless.

**Runtime overhead**

Interpreting an AST repeatedly may be slower than executing a compiled representation.

**Security responsibilities**

Externally supplied expressions require strict control over capabilities and resource usage.

### When to use Interpreter

Use it when:

- The application needs a small, composable language.
- Rules change independently of application code.
- Expressions need to be stored or reused.
- The same grammar applies to many different inputs.
- A structured representation is easier to validate than arbitrary conditionals.

Avoid it when:

- A few ordinary `if` statements are sufficient.
- The language would become more complicated than the problem.
- An established expression engine already provides the required functionality.
- Users do not need to define or modify expressions independently.
- The system would gain no meaningful flexibility from representing expressions as data.

## 17. Exercises

### Exercise 1 — Add `Not`

Add a `Not` expression:

```rust
Not(Box<Expr>)
```

It should reverse the result of its child expression.

Test it with both true and false expressions.

### Exercise 2 — Add equality

Introduce an equality expression:

```rust
Equals(Box<Expr>, Box<Expr>)
```

Decide whether equality should support numbers, booleans, or both.

What should happen when the two operands have different types?

### Exercise 3 — Add subtraction and multiplication

Extend the language with arithmetic operations.

Consider:

- Operator precedence.
- Integer overflow.
- Division by zero.
- Numeric type consistency.

### Exercise 4 — Implement a compile or validation phase

Before evaluation, validate that all identifiers exist and that operators receive compatible types.

For example:

```text
member >= 100000
```

should be rejected if `member` is boolean.

### Exercise 5 — Implement a recursive-descent parser

Support the following expression grammar:

```text
expression = term ("OR" term)*
term       = factor ("AND" factor)*
factor     = "true" | "false" | "(" expression ")"
```

Add numeric comparisons after the basic parser works.

### Exercise 6 — Add evaluation limits

Introduce a maximum AST depth or evaluation budget.

Test an expression that exceeds the configured limit.

Explain why a syntactically valid expression can still be unsafe to evaluate.

### Exercise 7 — Compare AST evaluation and bytecode interpretation

Take a simple expression:

```text
subtotal >= 100000 AND member
```

Represent it as an AST and as a sequence of bytecode instructions.

Compare:

- Complexity.
- Memory representation.
- Evaluation cost.
- Debugging.
- Extensibility.

Explain when the additional compilation step might be justified.

## Chapter summary

Interpreter is useful when an application needs to represent and evaluate a small language.

Rust enums are a natural way to model a closed grammar. Recursive variants use indirection such as `Box<Expr>` to represent nested expressions without creating infinitely sized types.

An abstract syntax tree captures the structure of an expression. The interpreter evaluates that structure, often using an environment to resolve identifiers.

A robust implementation separates:

- Parsing: converting text into an AST.
- Validation: checking whether the expression is meaningful and permitted.
- Evaluation: computing the result.

As the language grows, additional concerns appear: precedence, type checking, recursion depth, execution cost, security, and schema evolution.

The Interpreter pattern should not be used to turn every conditional into a language. It is useful when expressions need to become reusable, composable, inspectable data.

**The central idea is to represent rules as structured expressions so that the application can understand and evaluate them independently of how those rules were originally written.**

## Further reading

- Gang of Four — *Design Patterns: Elements of Reusable Object-Oriented Software*, Interpreter.
- Rust documentation — Enums and pattern matching.
- Rust documentation — `Box<T>` and recursive data structures.
- Compiler construction — Abstract syntax trees and recursive-descent parsing.
- Chapter 30 — Visitor: Adding Operations Without Reopening Models.