# Chapter 47

# Smart Pointers as Architectural Choices

## Learning objectives

By the end of this chapter, you should be able to:

- use `Box`, `Rc`, `Arc`, and `Weak` deliberately;
- understand heap indirection and why recursive data structures need it;
- distinguish unique ownership from shared ownership;
- understand how smart pointers represent graph relationships and lifetimes;
- use weak references to break ownership cycles;
- understand the relationship between smart pointers, trait objects, and dynamic dispatch;
- evaluate allocation, reference-counting, and synchronization trade-offs;
- recognize when ordinary ownership and borrowing are simpler than smart pointers.

## 1. What makes a pointer smart?

A pointer is a value that refers to another location in memory.

In lower-level programming, pointers are commonly used to represent relationships between data, access dynamically allocated memory, and navigate structures such as linked lists and trees.

Rust provides raw pointers too, but most everyday application code uses references and smart pointers.

A smart pointer is a type that behaves like a pointer while providing additional ownership or memory-management behavior.

For example:

- `Box<T>` owns a value allocated indirectly.
- `Rc<T>` provides shared ownership through reference counting.
- `Arc<T>` provides shared ownership with atomic reference counting.
- `Weak<T>` provides a non-owning reference to a reference-counted allocation.

These types are not interchangeable.

Each represents a different relationship between the owner, the value, and the lifetime of the allocation.

Consider the following questions:

1. Does the value need to be stored indirectly?
2. Should exactly one component own it?
3. Must multiple components own it independently?
4. Does the relationship cross thread boundaries?
5. Should a reference keep the target alive?
6. Does the architecture require runtime polymorphism?

The answers help determine which pointer type is appropriate.

**Smart pointers should represent a real ownership or indirection requirement, not serve as default field types.**

## 2. `Box<T>` — unique ownership and heap allocation

`Box<T>` is the simplest smart pointer to understand.

It provides unique ownership of a value stored indirectly, ordinarily on the heap.

```rust
fn main() {
    let value = Box::new(42);

    println!("{value}");
}
```

The variable `value` owns a `Box<i32>`.

The box owns the integer stored in its allocation.

When the box is dropped, the owned value is dropped and its allocation is released.

Conceptually:

```text
Stack
  |
  v
Box handle
  |
  v
Heap
  |
  v
  42
```

The important distinction is that the variable does not directly contain the integer in the ordinary way. It owns a pointer to the allocated value.

### Why use `Box`?

A box is useful when:

- a value needs heap allocation;
- a type needs a fixed-size representation despite containing recursive data;
- ownership should remain unique;
- a value needs to be represented behind a pointer;
- a trait object needs an owning pointer.

### Moving a box

Consider:

```rust
let first = Box::new(String::from("Rust"));

let second = first;
```

The box moves into `second`.

The ownership of the allocation transfers with it.

This does not require cloning the underlying string.

The original binding can no longer be used because ownership has moved.

This is the same ownership principle explored in Chapter 44, but the owned value is now reached through a pointer.

## 3. Recursive data structures and fixed-size types

One of the most important uses of `Box` is representing recursive types.

Consider an expression tree.

An expression can be:

- an integer literal;
- a negation of another expression.

A natural Rust definition might look like this:

```rust
enum Expr {
    Lit(i64),
    Neg(Expr),
}
```

But this definition cannot be represented as a normal finite-sized type.

Why?

To determine the size of `Expr`, the compiler would need to determine the size of `Neg(Expr)`.

That requires knowing the size of another `Expr`, which itself contains another `Expr`, continuing indefinitely.

Conceptually:

```text
Expr
  |
  v
Neg(Expr)
  |
  v
Neg(Neg(Expr))
  |
  v
Neg(Neg(Neg(Expr)))
  |
  v
...
```

The compiler needs to know the size of a type at compile time.

A recursively embedded value does not provide a finite size.

### Introducing indirection with `Box`

We can solve this by storing the recursive value indirectly:

```rust
enum Expr {
    Lit(i64),
    Neg(Box<Expr>),
}
```

Now the size of `Expr` is finite.

The `Box<Expr>` field has a known pointer-sized representation, regardless of how large the expression behind it becomes.

Conceptually:

```text
Expr
 |
 +---- Lit(i64)
 |
 +---- Neg
          |
          v
       Box<Expr>
          |
          v
       Heap allocation
          |
          v
       Another Expr
```

The recursive structure can now grow dynamically.

### A complete example

```rust
enum Expr {
    Lit(i64),
    Neg(Box<Expr>),
}

fn evaluate(expr: &Expr) -> i64 {
    match expr {
        Expr::Lit(value) => *value,
        Expr::Neg(inner) => -evaluate(inner),
    }
}

fn main() {
    let expression = Expr::Neg(Box::new(Expr::Lit(10)));

    assert_eq!(evaluate(&expression), -10);
}
```

The expression owns its nested expression through the box.

The evaluation function only borrows the expression because it does not need to take ownership.

This is a useful example of combining two different relationships:

- `Box` provides owned indirection.
- `&Expr` provides temporary read-only access.

### Other applications

The same technique appears in:

- syntax trees;
- abstract syntax trees;
- expression evaluators;
- recursive configuration structures;
- linked lists;
- nested document representations.

Whenever a type needs to contain another value of the same type recursively, indirection is often necessary.

`Box` is one of the simplest ways to provide it.

## 4. `Box` as a stable indirection boundary

A box separates the location of the owning handle from the location of the owned value.

This can be useful when the owner needs to move while the allocation remains separately owned.

For example:

```rust
let first = Box::new(String::from("Systems"));

let second = first;
```

Moving the box transfers the owning handle. The heap allocation does not need to be recreated merely because the box changed bindings.

This can simplify structures containing large or recursive values.

However, do not confuse heap allocation with a permanent address guarantee.

An ordinary `Box<T>` does not promise that the pointee can never be moved out of the box or otherwise relocated by a valid operation.

If an API requires a value to remain at a stable memory address for a particular lifetime, additional guarantees may be necessary. Chapter 54 examines pinning and self-referential constraints.

## 5. `Box<dyn Trait>` — owning a trait object

A box can also own a trait object.

Consider a system with multiple notification implementations:

```rust
trait Notifier {
    fn send(&self, message: &str);
}

struct EmailNotifier;

impl Notifier for EmailNotifier {
    fn send(&self, message: &str) {
        println!("Email: {message}");
    }
}

struct SmsNotifier;

impl Notifier for SmsNotifier {
    fn send(&self, message: &str) {
        println!("SMS: {message}");
    }
}
```

Both types implement the same trait.

A function could receive either implementation through a trait object:

```rust
fn notify(notifier: &dyn Notifier) {
    notifier.send("System update");
}
```

But what if a component needs to own a notifier whose concrete type is not known at compile time?

We can use:

```rust
Box<dyn Notifier>
```

For example:

```rust
fn create_notifier(use_email: bool) -> Box<dyn Notifier> {
    if use_email {
        Box::new(EmailNotifier)
    } else {
        Box::new(SmsNotifier)
    }
}
```

The function returns an owned value behind a trait-object interface.

The caller does not need to know whether the concrete value is an `EmailNotifier` or an `SmsNotifier`.

### What does the box provide here?

Two separate mechanisms are involved:

1. `Box` provides ownership and indirection.
2. `dyn Notifier` provides a dynamically dispatched trait-object interface.

The method call is resolved at runtime through the trait object's dispatch information.

The box owns the concrete value.

This is useful when a system needs to store heterogeneous implementations behind a common interface.

For example:

```rust
let notifiers: Vec<Box<dyn Notifier>> = vec![
    Box::new(EmailNotifier),
    Box::new(SmsNotifier),
];
```

The vector can hold different concrete notifier types because each element is represented through the same trait-object type.

### Does every trait object require `Box`?

No.

A trait object can appear behind different pointer types:

```rust
&dyn Notifier
Box<dyn Notifier>
Arc<dyn Notifier>
```

Their ownership relationships differ.

| Type | Relationship |
|---|---|
| `&dyn Notifier` | Borrowed trait object |
| `Box<dyn Notifier>` | Uniquely owned trait object |
| `Arc<dyn Notifier>` | Shared owned trait object |

The trait object provides dynamic dispatch. The pointer type determines how the underlying value is accessed and owned.

We will examine trait objects and dispatch more deeply in Chapter 48.

## 6. `Rc<T>` — shared ownership without threads

`Rc<T>` provides shared ownership through reference counting.

Multiple owners can hold handles to the same allocation.

```rust
use std::rc::Rc;

fn main() {
    let first = Rc::new(String::from("stable"));

    let second = first.clone();

    println!("{first}");
    println!("{second}");

    println!("Owners: {}", Rc::strong_count(&first));
}
```

Both variables refer to the same underlying string.

Cloning an `Rc` does not ordinarily clone the contained `String`. It creates another reference-counted handle and increments the strong reference count.

The allocation remains alive until its final strong owner is dropped.

### When is `Rc` useful?

Consider a graph in which several nodes refer to the same child.

```text
        Node A       Node B
            \        /
             \      /
              v    v
             Shared Node
```

The shared node must remain alive while either parent retains ownership.

Moving the node from one parent to another would not represent the intended relationship.

`Rc` expresses that multiple components independently retain ownership.

Other examples include:

- shared immutable configuration in a single-threaded application;
- UI component graphs;
- compiler intermediate representations;
- graph structures;
- single-threaded caches.

### `Rc` does not provide shared mutation by itself

`Rc<T>` allows multiple owners, but it does not automatically allow them to modify the contained value.

For shared mutation, an additional interior-mutability mechanism such as `RefCell<T>` may be required.

Chapter 46 explored this distinction.

## 7. `Arc<T>` — shared ownership across threads

`Arc<T>` provides atomically reference-counted ownership.

It is the thread-capable counterpart to `Rc<T>`.

```rust
use std::sync::Arc;

fn main() {
    let shared = Arc::new(String::from("stable"));

    let copy = Arc::clone(&shared);

    println!("{shared}");
    println!("{copy}");
}
```

Both handles refer to the same allocation.

The reference count uses atomic operations so that strong ownership can be managed safely when handles are created and dropped across threads.

### Why not use `Rc` everywhere?

`Rc` uses non-atomic reference counting.

It is designed for single-threaded use.

If multiple threads could modify its reference count concurrently without synchronization, the count could become inconsistent.

`Arc` uses atomic operations to handle this concurrency.

However, atomic reference counting has additional overhead.

Therefore:

- use `Rc` when shared ownership is confined to one thread;
- use `Arc` when shared ownership needs to cross thread boundaries.

### `Arc` does not automatically make the contents thread-safe

Consider:

```rust
Arc<RefCell<T>>
```

Wrapping a `RefCell<T>` in `Arc` does not make it safe to access from multiple threads.

`Arc` protects its reference-counting operations.

It does not automatically synchronize access to the inner value.

The contained type must satisfy the necessary `Send` and `Sync` requirements for the intended cross-thread use.

For shared mutation across threads, use an appropriate synchronization mechanism such as `Mutex<T>` or `RwLock<T>`.

This distinction is important because smart-pointer types can be nested, but their guarantees do not magically transfer to every inner type.

## 8. `Weak<T>` — references that do not own

Reference-counted ownership can introduce cycles.

Consider a parent-child relationship:

```text
Parent
  |
  | strong reference
  v
Child
  |
  | strong reference
  v
Parent
```

If both objects hold strong references to each other, neither can be dropped.

Each object keeps the other's strong reference count above zero.

This is a reference cycle.

`Weak<T>` provides a way to represent a relationship without keeping the target alive.

Consider:

```rust
use std::rc::{Rc, Weak};

struct Parent {
    child: Option<Rc<Child>>,
}

struct Child {
    parent: Option<Weak<Parent>>,
}
```

The parent strongly owns the child.

The child has a weak reference to the parent.

Conceptually:

```text
Parent ----strong----> Child
   ^                      |
   |                      |
   +---------weak---------+
```

The weak reference does not contribute to the strong ownership count.

If the parent loses its final strong owner, the parent can be dropped even though the child still contains a weak reference.

### Upgrading a weak reference

A weak reference cannot directly access the underlying value.

It must first be upgraded:

```rust
if let Some(parent) = weak_parent.upgrade() {
    // The parent is still alive.
}
```

`upgrade()` returns an `Option`:

- `Some(Rc<T>)` if the allocation still has a strong owner;
- `None` if the value has already been destroyed.

This is important because a weak reference does not guarantee the target still exists.

### What happens to the allocation?

When the final strong reference disappears, the contained value is dropped.

Weak references may still keep the reference-counting allocation's control information alive until those weak handles are also dropped.

This allows the implementation to determine safely that upgrading the weak reference is no longer possible.

### When is `Weak` useful?

Common examples include:

- parent pointers in trees;
- non-owning graph edges;
- observer relationships;
- caches that should not keep objects alive;
- back-references between components.

A useful design rule is:

**Use strong references for ownership relationships and weak references for relationships that should not determine the target's lifetime.**

## 9. Smart pointers and graph architecture

Smart pointers are particularly useful when designing graphs.

A tree and a general graph have different ownership requirements.

### Tree with one clear owner

Consider:

```text
        Root
       /    \
      A      B
     / \    / \
    C   D  E   F
```

Each child has one parent.

A simple ownership structure can represent this naturally:

```rust
struct Node {
    value: i32,
    children: Vec<Node>,
}
```

Each parent owns its children.

There is no need for reference counting if no other component needs independent ownership of those nodes.

### Graph with shared nodes

Now consider:

```text
        A       B
         \     /
          \   /
           Shared
```

The shared node has multiple incoming relationships.

If both A and B need to own it independently, reference counting may be appropriate.

```rust
use std::rc::Rc;

struct Node {
    value: i32,
    children: Vec<Rc<Node>>,
}
```

This represents shared immutable nodes.

If the graph also requires parent navigation, a weak reference may be appropriate for the back-reference.

### Ownership is not the same as connectivity

A graph edge does not automatically imply ownership.

A component may need to navigate to another node without being responsible for keeping it alive.

That is precisely the distinction between strong and weak references.

Before selecting pointer types, classify every relationship:

- Does this edge own the target?
- Does this edge merely refer to the target?
- Should the target remain alive if this edge is the only remaining reference?
- Can the target have multiple independent owners?

The answers determine the ownership structure.

## 10. `Arc<Mutex<T>>` is a combination of architectural layers

Consider:

```rust
Arc<Mutex<T>>
```

This type is often treated as a standard solution for shared mutable state.

But it combines separate responsibilities.

Read it from the inside out:

1. `T` is the actual data.
2. `Mutex<T>` provides synchronized exclusive access.
3. `Arc<Mutex<T>>` provides shared ownership of that synchronized resource.

Conceptually:

```text
          Arc handles
          /        \
         v          v
       Owner A    Owner B
          \        /
           \      /
          Mutex<T>
              |
              v
           Shared T
```

The `Arc` controls the lifetime of the allocation.

The `Mutex` controls access to the contained value.

The combination does not mean every component should receive unrestricted access to the same state.

It simply makes that ownership and synchronization arrangement possible.

For example, a worker pool may share access to a job counter.

But if workers only need to submit completed jobs to a single owner, a message-passing design might be simpler.

The smart pointer should represent the actual architecture, not become a default wrapper around every piece of application state.

## 11. Allocation and performance trade-offs

Smart pointers introduce costs and constraints that should be considered.

### `Box<T>`

Potential costs:

- heap allocation and deallocation;
- pointer indirection;
- reduced locality compared with inline storage in some layouts.

Useful benefits:

- unique ownership;
- recursive data structures;
- indirect storage of large values;
- ownership of trait objects.

### `Rc<T>`

Potential costs:

- reference-count updates;
- reference-count storage;
- pointer indirection;
- runtime ownership management.

Useful benefits:

- multiple owners in one thread;
- shared immutable graph nodes;
- flexible object lifetimes.

### `Arc<T>`

Potential costs:

- atomic reference-count operations;
- allocation and indirection;
- possible contention around reference-count cache lines in heavily shared workloads.

Useful benefits:

- shared ownership across threads;
- independent handles with a common lifetime.

### `Weak<T>`

Potential costs:

- weak-reference bookkeeping;
- upgrading before accessing the target;
- an optional failure path when the target no longer exists.

Useful benefits:

- non-owning graph relationships;
- avoiding reference cycles;
- observing objects without keeping them alive.

These costs should be evaluated in context.

A pointer indirection may be insignificant compared with parsing, network I/O, or database access.

Conversely, a hot data structure accessed millions of times may be sensitive to allocation patterns and cache locality.

Measure real workloads before optimizing based on assumptions.

## 12. When ordinary ownership is better

Smart pointers are useful, but they can also introduce unnecessary complexity.

Consider a tree where every node has exactly one parent and each parent owns its children.

Using `Rc<RefCell<Node>>` everywhere may create:

- unnecessary reference counts;
- runtime borrow checks;
- possible reference cycles;
- more complicated mutation rules.

A simpler structure may be sufficient:

```rust
struct Node {
    value: i32,
    children: Vec<Node>,
}
```

Likewise, a function that temporarily accesses a value may need only a reference:

```rust
fn inspect(value: &String) {
    println!("{value}");
}
```

There is no reason to wrap the string in `Arc` merely because several functions read it during one call.

### A selection guide

| Requirement | Suitable starting point |
|---|---|
| One owner, ordinary value | `T` |
| One owner, heap indirection | `Box<T>` |
| Temporary read access | `&T` |
| Temporary mutable access | `&mut T` |
| Multiple owners in one thread | `Rc<T>` |
| Multiple owners across threads | `Arc<T>` |
| Non-owning reference to an `Rc` allocation | `Weak<T>` from `Rc` |
| Non-owning reference to an `Arc` allocation | `Weak<T>` from `Arc` |
| Owned trait object | `Box<dyn Trait>` |
| Shared trait object | `Rc<dyn Trait>` or `Arc<dyn Trait>` |

For shared mutation, combine these ownership types with the appropriate interior-mutability or synchronization mechanism discussed in Chapter 46.

## 13. Common mistakes

### Mistake 1: Using `Box` when ordinary ownership is enough

Not every value needs heap allocation.

If a value can naturally live inside its owner, adding a box introduces indirection without necessarily providing a benefit.

### Mistake 2: Using `Rc` when a single owner is sufficient

Reference counting adds bookkeeping.

If ownership can move naturally between components, prefer ordinary ownership.

### Mistake 3: Using `Arc` without needing cross-thread ownership

`Arc` performs atomic reference-count operations.

If shared ownership remains within one thread, `Rc` may be simpler and cheaper.

### Mistake 4: Assuming `Arc` makes the inner value thread-safe

The inner type still needs to satisfy the relevant thread-safety constraints.

For shared mutation, synchronization is a separate requirement.

### Mistake 5: Using strong references for every graph edge

Strong references can create cycles.

Determine which edges represent ownership and which represent navigation.

Use weak references for non-owning relationships when appropriate.

### Mistake 6: Treating `Box<dyn Trait>` as only a trait feature

It combines heap indirection, ownership, and dynamic dispatch.

These are separate design choices, even though they appear together in one type.

### Mistake 7: Choosing pointers before understanding the data model

A tree, a directed acyclic graph, a cyclic graph, and a shared immutable object graph have different ownership requirements.

Start with the relationships between objects, then select pointer types.

## 14. Exercises

### Exercise 1 — Model a recursive expression with `Box`

Design an expression enum that supports:

- integer literals;
- addition;
- subtraction;
- negation.

Use `Box` where recursive indirection is required.

Write an evaluator that borrows the expression and returns its numerical result.

Explain why the recursive fields cannot all be stored inline.

### Exercise 2 — Replace a shared `Rc` with owned values

Start with a structure in which several nodes share an `Rc<Node>`.

Redesign it using ordinary owned values where possible.

Explain:

- which ownership relationships changed;
- whether any data duplication was introduced;
- whether the resulting structure still represents the intended graph;
- whether shared ownership was actually necessary.

### Exercise 3 — Add weak parent pointers to a tree

Design a tree in which parents own children, but children can navigate back to their parent.

Use strong ownership for the parent-to-child relationship and weak references for the child-to-parent relationship.

Explain what happens when the parent is dropped and why the weak reference cannot guarantee the parent still exists.

### Exercise 4 — Compare `Arc` and plain cloning

Consider a large immutable configuration structure.

Compare two designs:

1. Clone the configuration for each worker.
2. Share the configuration through `Arc`.

Discuss:

- the cost of cloning the contained data;
- the cost of atomic reference counting;
- memory usage;
- the lifetime requirements;
- whether the configuration is actually expensive to duplicate.

Explain when each approach is appropriate.

### Exercise 5 — Explain why `Arc<Mutex<T>>` is a graph with synchronization

Draw the ownership and access relationships represented by:

```rust
Arc<Mutex<T>>
```

Identify:

- the reference-counted allocation;
- the shared owners;
- the synchronization boundary;
- the protected data.

Explain why `Arc` and `Mutex` provide different guarantees.

### Exercise 6 — Choose smart pointers for a compiler syntax tree

Design a syntax tree in which:

- each expression owns its child expressions;
- some nodes need to be stored behind a common interface;
- the compiler must traverse the tree without taking ownership.

Identify where `Box`, ordinary references, or trait objects may be useful.

Explain whether shared ownership is actually required.

### Exercise 7 — Diagnose a reference cycle

Design two components that hold strong references to each other.

Explain why dropping external handles does not necessarily destroy the components.

Replace one reference with `Weak` and explain how the ownership lifecycle changes.

## Chapter summary

Smart pointers encode ownership and indirection decisions.

`Box<T>` provides unique ownership of an indirectly stored value. It is particularly useful for recursive data structures and owned trait objects.

`Rc<T>` provides shared ownership within a single thread, while `Arc<T>` uses atomic reference counting to support shared ownership across threads when the contained type satisfies the required thread-safety constraints.

`Weak<T>` provides non-owning references that do not keep the target value alive. It is useful for graph navigation and breaking strong-reference cycles.

A trait object can be placed behind `Box`, `Rc`, or `Arc`, depending on whether the interface should be uniquely owned, shared within one thread, or shared across threads.

Smart pointers introduce allocation, indirection, reference-counting, and synchronization considerations. Their benefits should justify those costs.

The central principle is:

**Choose a smart pointer because its ownership and indirection guarantees match the architecture, not because every reference needs a wrapper.**

### Connection to the next chapter

This chapter examined how smart pointers represent ownership and indirection.

Chapter 48, *Trait Objects, Generics, and Dispatch*, examines the polymorphism side of the design.

It explores how Rust chooses between static and dynamic dispatch, how trait objects work, what object safety means, and how generic and dynamic interfaces affect extensibility and performance.