# Chapter 15

# Composite: One Operation Across a Part-Whole Hierarchy

## Learning objectives

By the end of this chapter, you should be able to:

- Explain the Composite pattern and the part-whole hierarchy it represents.
- Model individual objects and containers through a common interface.
- Implement recursive structures using Rust enums, traits, and generics.
- Understand why recursive types require indirection.
- Choose between closed enum hierarchies and open trait-based hierarchies.
- Manage ownership in trees and graphs.
- Understand the risks of shared mutable state and reference cycles.
- Design traversal and mutation operations for composite structures.
- Recognize when Composite is useful and when a simpler collection is sufficient.

## 1. The problem: a filesystem with files and directories

Consider a backup application.

Its responsibility is to calculate how much storage space a particular directory occupies.

A directory may contain:

- Individual files.
- Other directories.
- More files inside those directories.
- Further nested directories.

For example:

```text
project/
├── README.md
├── Cargo.toml
├── src/
│   ├── main.rs
│   └── lib.rs
└── docs/
    ├── architecture.md
    └── examples/
        └── overview.md
```

A file has a size.

A directory's size is the combined size of its contents.

At first, this appears straightforward. We could write one function for files and another for directories.

But as the application grows, more operations appear:

- Calculate total size.
- Count entries.
- Search for a file.
- Print the directory structure.
- Calculate the number of nested directories.
- Apply permissions.
- Generate backup metadata.

Each operation would need to distinguish between files and directories and recursively process directory contents.

We could repeatedly write this branching logic throughout the application.

A better approach is to give individual objects and containers a common interface.

The caller can then perform an operation without needing to know whether the current object is a file or a directory.

That is the central idea behind the **Composite pattern**.

## 2. What is the Composite pattern?

Composite is a structural design pattern that organizes objects into a tree-like part-whole hierarchy.

It allows individual objects and collections of objects to be treated through a common interface.

There are two fundamental kinds of components:

**Leaf**

An individual object that does not contain other components.

Examples:

- A file.
- A text node.
- A graphical shape.
- A single employee.

**Composite**

An object that contains other components.

Examples:

- A directory containing files.
- A document containing sections.
- A graphical group containing shapes.
- A department containing employees and smaller departments.

The important characteristic is that both can participate in the same interface.

A caller can request the size of a file or a directory without writing separate logic for each.

Conceptually:

```text
                 Component
                     |
              -------------
              |           |
             Leaf      Composite
                           |
                    ---------------
                    |      |      |
                   Leaf   Leaf  Composite
                                  |
                                Leaf
```

The composite recursively contains other components.

The structure can be nested to arbitrary depth, subject to the application's resource limits.

## 3. The common interface

Let's start with the filesystem example.

We define a trait representing the operation the application needs:

```rust
trait Node {
    fn size(&self) -> u64;
}
```

A file is a leaf.

```rust
struct File {
    bytes: u64,
}

impl Node for File {
    fn size(&self) -> u64 {
        self.bytes
    }
}
```

A directory is a composite.

```rust
struct Directory {
    children: Vec<Box<dyn Node>>,
}

impl Node for Directory {
    fn size(&self) -> u64 {
        self.children
            .iter()
            .map(|child| child.size())
            .sum()
    }
}
```

The directory stores a collection of objects implementing `Node`.

When calculating its size, it asks every child for its size and adds the results.

If a child is another directory, that directory performs the same operation on its own children.

The operation is recursive.

### Constructing a hierarchy

```rust
fn main() {
    let root = Directory {
        children: vec![
            Box::new(File { bytes: 30 }),
            Box::new(Directory {
                children: vec![
                    Box::new(File { bytes: 70 }),
                ],
            }),
        ],
    };

    assert_eq!(root.size(), 100);
}
```

The structure looks like:

```text
Root Directory
├── File (30 bytes)
└── Directory
    └── File (70 bytes)
```

The root does not need to know which children are files and which are directories.

It only needs to know that each child implements `Node`.

This is the main benefit of Composite: the same operation works across leaves and containers.

## 4. Understanding recursive operations

The `size()` method follows a simple recursive rule.

For a file:

\[
\operatorname{size}(\text{File}) = \text{bytes}
\]

For a directory:

\[
\operatorname{size}(\text{Directory}) =
\sum_{c \in \text{children}} \operatorname{size}(c)
\]

This definition naturally handles arbitrary nesting.

For example:

```text
Root
├── A (10)
├── B (20)
└── C
    ├── D (30)
    └── E
        └── F (40)
```

The calculations are:

\[
\operatorname{size}(E) = 40
\]

\[
\operatorname{size}(C) = 30 + 40 = 70
\]

\[
\operatorname{size}(Root) = 10 + 20 + 70 = 100
\]

The same method works regardless of the nesting depth.

This is a particularly useful property of recursive structures: the parent does not need to understand the internal structure of its children.

It delegates the operation.

### Recursion and termination

A recursive operation must eventually reach a base case.

In this example, a file is the base case.

It returns its own size without visiting other objects.

Directories recursively process their children.

If the structure is a valid finite tree, this process eventually reaches leaves and terminates.

A cyclic graph is different. We will examine that distinction later.

## 5. A closed hierarchy using enums

The trait-object implementation is flexible, but it is not the only way to represent a composite.

If the application has a fixed set of node types, an enum can be simpler.

```rust
enum FileSystemNode {
    File {
        bytes: u64,
    },
    Directory {
        children: Vec<FileSystemNode>,
    },
}
```

We can implement the same operation:

```rust
impl FileSystemNode {
    fn size(&self) -> u64 {
        match self {
            Self::File { bytes } => *bytes,

            Self::Directory { children } => {
                children.iter().map(Self::size).sum()
            }
        }
    }
}
```

Usage:

```rust
fn main() {
    let root = FileSystemNode::Directory {
        children: vec![
            FileSystemNode::File { bytes: 30 },

            FileSystemNode::Directory {
                children: vec![
                    FileSystemNode::File { bytes: 70 },
                ],
            },
        ],
    };

    assert_eq!(root.size(), 100);
}
```

The recursive structure remains the same.

The difference is how the possible component types are represented.

With an enum, the compiler knows every possible variant.

The `match` expression handles those variants explicitly.

### Why choose an enum?

An enum is useful when:

- The set of component types is known.
- The application controls the entire hierarchy.
- Exhaustive matching is desirable.
- Runtime plugin implementations are unnecessary.
- A straightforward representation is more valuable than an open extension mechanism.

If we later add a `SymbolicLink` variant, the compiler can help identify every match that needs to handle it.

This is an important advantage of closed type hierarchies.

## 6. Why recursive types need indirection

Rust has a strict requirement: every value must have a known size at compile time.

Consider this enum:

```rust
enum FileSystemNode {
    File {
        bytes: u64,
    },
    Directory {
        children: FileSystemNode,
    },
}
```

This type is invalid.

Why?

The `Directory` variant contains another `FileSystemNode` directly.

But that nested value could itself contain another directory, which contains another directory, and so on.

The compiler cannot determine a finite size for the type.

Conceptually:

```text
FileSystemNode
    contains FileSystemNode
        contains FileSystemNode
            contains FileSystemNode
                ...
```

The type has an infinitely recursive size.

### Introducing indirection

We solve this by storing recursive values behind a pointer-like structure.

For example:

```rust
enum FileSystemNode {
    File {
        bytes: u64,
    },
    Directory {
        children: Vec<FileSystemNode>,
    },
}
```

This works because `Vec<T>` has a fixed-size representation. Its elements are stored in a separately allocated buffer.

The vector itself does not contain an infinitely recursive sequence of inline values.

Another option is `Box<T>`:

```rust
enum Node {
    File {
        bytes: u64,
    },
    Directory {
        first_child: Option<Box<Node>>,
    },
}
```

`Box<T>` stores the value on the heap and keeps a fixed-size owning pointer in the parent.

Other options include `Rc<T>` and `Arc<T>`, which provide shared ownership.

The choice depends on the ownership model.

### Important distinction

A recursive collection does not always need an explicit `Box`.

`Vec<Node>` already provides the necessary indirection through its heap allocation.

But a direct recursive field such as `child: Node` needs indirection.

Rust's compiler catches infinitely sized recursive types before the program can be built.

## 7. Trait objects versus enums

Both implementations represent a composite, but they offer different trade-offs.

| Trait objects | Enums |
|---|---|
| Open set of implementations | Closed set of variants |
| Supports implementations from separate modules or crates | Variants are declared centrally |
| Uses dynamic dispatch | Uses pattern matching |
| Can store heterogeneous implementations through `Box<dyn Trait>` | Can store different variants in one enum |
| Requires trait-object compatibility | Does not require object-safe traits |
| Concrete implementation is hidden behind a trait object | Concrete variant is known when matching |

### Trait objects: an open component family

Consider an application that allows third-party plugins to introduce new component types.

A plugin may define:

```rust
struct RemoteFile {
    bytes: u64,
}

impl Node for RemoteFile {
    fn size(&self) -> u64 {
        self.bytes
    }
}
```

The existing directory implementation can store it without knowing its concrete type:

```rust
let directory = Directory {
    children: vec![
        Box::new(RemoteFile { bytes: 500 }),
    ],
};
```

This is useful when the set of component types is intended to remain open.

### Enums: a closed component family

If the application only supports ordinary files and directories, an enum is often simpler.

The compiler knows the complete set of variants.

The application can use exhaustive pattern matching and avoid a trait-object vtable for every operation.

Neither representation is universally better.

The design should reflect whether the component family is open or closed.

## 8. Ownership in composite structures

A composite usually owns its children.

A directory owns the files and subdirectories it contains.

The ownership relationship is naturally expressed using `Vec<T>` or `Vec<Box<dyn Node>>`.

For example:

```rust
struct Directory {
    children: Vec<FileSystemNode>,
}
```

This representation is useful because:

- The directory owns its children.
- Dropping the directory drops its owned descendants.
- There is one clear ownership path.
- The hierarchy is naturally represented as a tree.

Rust's ownership system makes the lifetime of the hierarchy explicit.

### Why use `Box<dyn Node>`?

The earlier trait-based implementation uses:

```rust
children: Vec<Box<dyn Node>>
```

Each boxed child is owned by the directory.

The `Box` provides a fixed-size pointer to the dynamically sized trait object.

The vector can therefore contain different concrete implementations of `Node`.

The cost is that each boxed object generally requires a separate heap allocation.

For small closed hierarchies, an enum can avoid this particular trait-object allocation.

### Shared ownership

Sometimes a component belongs to more than one parent.

For example, a graphical scene may allow multiple groups to refer to the same immutable asset.

In that case, single ownership through `Box` may not represent the desired relationship.

Rust provides `Rc<T>` for shared ownership in single-threaded programs and `Arc<T>` for shared ownership across threads.

However, shared ownership changes the structure from a strict tree into a graph-like relationship.

That distinction becomes important when designing traversal and mutation.

## 9. Shared ownership, interior mutability, and cycles

A tree has a simple ownership direction:

```text
Root
 |
 +-- A
 |
 +-- B
      |
      +-- C
```

Every child has one parent.

There is no path from a child back to an ancestor.

A graph can have more complex relationships:

```text
A ----> B
|       |
|       v
+-----> C
```

A component may be referenced from multiple places.

Rust can represent shared mutable nodes with `Rc<RefCell<T>>`.

- `Rc<T>` provides shared ownership.
- `RefCell<T>` provides runtime-checked interior mutability.

For example:

```rust
use std::cell::RefCell;
use std::rc::Rc;

type SharedNode = Rc<RefCell<GraphNode>>;

struct GraphNode {
    name: String,
    children: Vec<SharedNode>,
}
```

A parent can hold shared references to its children.

This is useful for graph structures where multiple owners need to access or mutate the same node.

But it introduces additional responsibilities.

### Reference cycles

Consider two nodes:

```text
A ----> B
^       |
|       |
+-------+
```

If both nodes hold strong `Rc` references to each other, their reference counts never reach zero.

Dropping the external references does not destroy either node because each still owns a reference to the other.

This creates a memory leak.

The solution is to avoid strong ownership cycles.

Rust provides `Weak<T>` for non-owning references.

A parent may own its children through `Rc`, while children keep a `Weak` reference to their parent.

Conceptually:

```text
Parent
  |
  | strong Rc
  v
Child
  |
  | weak Weak
  v
Parent
```

The child can attempt to access the parent by calling `upgrade()`.

If the parent has already been dropped, `upgrade()` returns `None`.

### Why a strict tree is simpler

If the application only needs a tree, do not introduce shared ownership and interior mutability without a reason.

A structure using `Vec<FileSystemNode>` or `Vec<Box<dyn Node>>` is easier to reason about.

There is no need to manage reference counts, runtime borrow checks, or cycles.

Use a graph representation when the domain genuinely requires shared nodes or multiple relationships.

## 10. Traversal beyond size calculation

The Composite pattern is not limited to calculating totals.

Once components share a common structure, many operations can be defined recursively.

Consider counting the total number of files.

For a file:

\[
\operatorname{count}(\text{File}) = 1
\]

For a directory:

\[
\operatorname{count}(\text{Directory}) =
\sum_{c \in \text{children}} \operatorname{count}(c)
\]

An enum implementation:

```rust
impl FileSystemNode {
    fn count_files(&self) -> usize {
        match self {
            Self::File { .. } => 1,

            Self::Directory { children } => {
                children.iter().map(Self::count_files).sum()
            }
        }
    }
}
```

We can also count directories:

```rust
impl FileSystemNode {
    fn count_directories(&self) -> usize {
        match self {
            Self::File { .. } => 0,

            Self::Directory { children } => {
                1 + children
                    .iter()
                    .map(Self::count_directories)
                    .sum::<usize>()
            }
        }
    }
}
```

The same recursive structure supports both operations.

### Searching

Suppose we want to determine whether a file with a particular name exists.

We can extend the node representation:

```rust
enum FileSystemNode {
    File {
        name: String,
        bytes: u64,
    },
    Directory {
        name: String,
        children: Vec<FileSystemNode>,
    },
}
```

A search operation can recursively inspect children:

```rust
impl FileSystemNode {
    fn contains(&self, target: &str) -> bool {
        match self {
            Self::File { name, .. } => name == target,

            Self::Directory { name, children } => {
                name == target
                    || children
                        .iter()
                        .any(|child| child.contains(target))
            }
        }
    }
}
```

The operation works for files and directories.

The caller does not need to know the nesting depth.

### Complexity

For a tree containing \(n\) nodes, a complete traversal generally takes:

\[
O(n)
\]

Each node is visited once.

The auxiliary memory usage depends on the traversal approach.

A recursive depth-first traversal uses call-stack space proportional to the tree depth:

\[
O(h)
\]

where \(h\) is the maximum nesting depth.

For extremely deep structures, an explicit stack may be preferable to avoid exhausting the call stack.

## 11. Mutating a composite

Reading a composite structure is relatively straightforward.

Mutation requires more careful API design.

For example, a directory may need to support adding and removing children.

An enum representation can expose methods:

```rust
impl FileSystemNode {
    fn add_child(&mut self, child: FileSystemNode) -> Result<(), &'static str> {
        match self {
            Self::Directory { children } => {
                children.push(child);
                Ok(())
            }

            Self::File { .. } => Err("cannot add children to a file"),
        }
    }
}
```

The method prevents callers from treating a file as a container.

This is a useful example of preserving invariants through the public API.

A file cannot acquire children simply because both files and directories share a common conceptual component role.

### Uniform interface does not mean identical capabilities

Composite makes leaves and containers usable through common operations.

It does not mean every operation makes sense for every component.

For example:

- A file can report its size.
- A directory can report its total size.
- A directory can accept children.
- A file cannot accept children.

This distinction is important when designing a component interface.

Do not put every possible operation into a single trait if some implementations cannot meaningfully support them.

Possible alternatives include:

- A small common trait for shared operations.
- Separate traits for container-specific capabilities.
- An enum with explicit variant handling.
- A domain API that exposes mutation only through the composite type.

The interface should reflect actual capabilities rather than force every component to pretend it supports the same behaviour.

## 12. Error handling and size calculations

The simple `size()` examples return `u64`.

However, summing many file sizes can overflow the range of `u64`.

The original example uses:

```rust
children.iter().map(Self::size).sum()
```

This is suitable for demonstrating the pattern, but production code should consider overflow.

A safer version returns a result:

```rust
#[derive(Debug, PartialEq, Eq)]
enum SizeError {
    Overflow,
}

impl FileSystemNode {
    fn checked_size(&self) -> Result<u64, SizeError> {
        match self {
            Self::File { bytes } => Ok(*bytes),

            Self::Directory { children } => {
                children.iter().try_fold(0_u64, |total, child| {
                    let child_size = child.checked_size()?;

                    total
                        .checked_add(child_size)
                        .ok_or(SizeError::Overflow)
                })
            }
        }
    }
}
```

Now an overflowing calculation produces an explicit error rather than silently producing an incorrect result or depending on build-mode overflow behaviour.

This is a useful reminder: design patterns describe structure, but they do not remove ordinary correctness requirements such as error handling.

## 13. Composite and the other structural patterns

Composite, Adapter, Bridge, and Decorator all use structural techniques, but their design intentions differ.

| Pattern | Main purpose |
|---|---|
| Adapter | Make incompatible interfaces collaborate |
| Bridge | Separate abstraction from implementation |
| Composite | Treat individual objects and containers uniformly |
| Decorator | Add behaviour around an existing interface |

Consider a graphical application.

- Adapter can make an external graphics library conform to the application's rendering interface.
- Bridge can separate drawing abstractions from rendering backends.
- Composite can represent groups of shapes containing other groups.
- Decorator can add logging, caching, or other optional behaviour around a renderer.

These patterns can work together.

A composite graphical scene might contain decorated rendering components, while a Bridge separates the scene abstraction from the rendering backend.

The choice depends on the design pressure.

## 14. When should you use Composite?

Composite is useful when:

- The domain naturally contains nested parts and wholes.
- Individual objects and containers should support common operations.
- The hierarchy can grow to arbitrary depth.
- Operations should recursively process nested structures.
- Callers should not need to distinguish leaves from containers for common operations.

Typical applications include:

**Filesystems**

Directories contain files and other directories.

**Graphical editors**

Groups contain shapes, text, images, and other groups.

**Document systems**

Documents contain sections, paragraphs, and nested elements.

**Organization structures**

Departments contain employees and smaller departments.

**Expression trees**

Expressions contain literals, operators, and other expressions.

**User interfaces**

Layouts contain widgets and nested layouts.

### When Composite is unnecessary

Composite may be excessive when:

- The structure is always flat.
- Containers and individual elements require completely different operations.
- There is no meaningful recursive behaviour.
- A simple `Vec<T>` already expresses the requirement.
- The abstraction makes straightforward code harder to understand.

For example, a list of independent log entries does not need a Composite hierarchy simply because it contains multiple objects.

Use the pattern when the domain has a genuine part-whole relationship.

## 15. Common mistakes

### 1. Confusing a collection with a Composite

A collection is simply a group of values.

Composite models a part-whole relationship where both individual components and containers participate in a common interface.

### 2. Forgetting recursive ownership requirements

A directly recursive enum or struct may have an infinitely sized representation.

Use `Vec`, `Box`, or another suitable indirection.

### 3. Introducing `Rc<RefCell<T>>` unnecessarily

Shared mutable ownership introduces runtime borrow checks and more complicated lifetimes.

A strict tree can usually use ordinary ownership.

### 4. Ignoring reference cycles

Strong reference cycles in `Rc` or `Arc` graphs can prevent values from being dropped.

Use `Weak` for non-owning back-references where appropriate.

### 5. Making every operation part of one enormous trait

Not every component supports every operation.

Keep common behaviour separate from container-specific capabilities.

### 6. Ignoring traversal depth

A deeply nested structure can exhaust the call stack during recursive traversal.

For untrusted or extremely deep inputs, consider iterative traversal with an explicit stack.

### 7. Assuming trait objects are always better than enums

Trait objects provide an open implementation set.

Enums provide exhaustive handling for a closed set.

Choose according to the domain.

### 8. Hiding mutation behind interior mutability

`RefCell` and synchronization primitives can be useful, but they should not be introduced merely to avoid designing clear ownership relationships.

Prefer ordinary mutable references when they express the required operation.

## Exercises

1. **Filesystem operations:** Extend the filesystem composite with `name()` and `count_entries()` operations.

2. **Nested directories:** Build a directory tree with at least three levels. Verify the total size and number of files.

3. **Expression tree:** Represent arithmetic expressions using a recursive enum with literals, addition, subtraction, and multiplication. Implement an evaluation method.

4. **Graphical groups:** Design a `Shape` trait and a `Group` composite that can contain circles, rectangles, and other groups.

5. **Enum versus trait object:** Implement the same filesystem hierarchy using an enum and trait objects. Compare their flexibility and complexity.

6. **Overflow:** Implement checked size calculation and test the overflow case.

7. **Graph ownership:** Design a graph where multiple parents can refer to the same child. Explain why ordinary single ownership is insufficient and where `Rc` or `Arc` would be appropriate.

8. **Cycle prevention:** Create a parent-child relationship using `Rc` and `Weak`. Explain how the weak reference prevents a strong ownership cycle.

9. **Traversal:** Implement iterative depth-first traversal using an explicit stack. Compare its memory behaviour with recursive traversal.

10. **Design review:** A document editor represents a document as a hierarchy of sections, paragraphs, and text nodes. Identify which types are leaves and which are composites. Choose between an enum and trait objects and justify the decision.

## Chapter summary

Composite represents part-whole hierarchies in which individual objects and containers can be treated through a common interface.

The pattern is particularly useful for recursive structures such as filesystems, document trees, graphical groups, and expression trees.

In Rust, common implementation approaches include:

- **Enums** for closed component hierarchies.
- **Traits and trait objects** for open component families.
- **Generics** for statically dispatched component structures.
- **`Vec` and `Box`** for recursive ownership and indirection.
- **`Rc` and `Arc`** for shared ownership.
- **`Weak`** for non-owning references that help prevent reference cycles.

The most important design decision is whether the domain is a strict tree or a graph with shared relationships.

A strict tree is usually easier to model with ordinary ownership. A graph may require shared ownership and careful cycle management.

Composite should make recursive structures easier to work with, not introduce unnecessary layers into a simple collection.

## Further reading

- *Design Patterns: Elements of Reusable Object-Oriented Software* — Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides (Composite).
- [The Rust Book — Enums](https://doc.rust-lang.org/book/ch06-00-enums.html).
- [The Rust Book — `Box<T>`](https://doc.rust-lang.org/book/ch15-01-box.html).
- [The Rust Book — Shared State and `Rc<T>`](https://doc.rust-lang.org/book/ch15-04-rc.html).
- [The Rust Book — Interior Mutability and `RefCell<T>`](https://doc.rust-lang.org/book/ch15-05-interior-mutability.html).
- [Rust standard library — `Weak`](https://doc.rust-lang.org/std/rc/struct.Weak.html).
- [Rust standard library — `Arc`](https://doc.rust-lang.org/std/sync/struct.Arc.html).
- Chapter 2: Coupling, Cohesion, and Separation of Concerns.
- Chapter 4: Composition, Inheritance, and the Shape of a System.