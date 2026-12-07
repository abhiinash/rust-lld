# Chapter 15

# Composite: One Operation Across a Part-Whole Hierarchy

## Learning objectives

- represent recursive component structures;
- expose uniform operations for leaves and containers;
- manage ownership in recursive graphs;
- avoid type erasure when closed enum variants are sufficient;
- discuss cycles, traversal, and mutation.

## The filesystem with directories and files

A backup system computes size for files and directories. A directory contains files and directories; the operation must work across both.

```rust
trait Node {
    fn size(&self) -> u64;
}

struct File { bytes: u64 }
impl Node for File { fn size(&self) -> u64 { self.bytes } }

struct Directory { children: Vec<Box<dyn Node>> }
impl Node for Directory {
    fn size(&self) -> u64 { self.children.iter().map(|child| child.size()).sum() }
}

fn main() {
    let root = Directory { children: vec![
        Box::new(File { bytes: 30 }),
        Box::new(Directory { children: vec![Box::new(File { bytes: 70 })] }),
    ] };
    assert_eq!(root.size(), 100);
}
```

The caller uses `size()` on either kind. Trait objects are useful for open node plugins, while an enum is simpler for a closed hierarchy:

```rust
enum FileSystemNode {
    File { bytes: u64 },
    Directory(Vec<FileSystemNode>),
}

impl FileSystemNode {
    fn size(&self) -> u64 {
        match self {
            Self::File { bytes } => *bytes,
            Self::Directory(children) => children.iter().map(Self::size).sum(),
        }
    }
}
```

## Ownership

Recursive structs need indirection (`Box`, `Vec`, or `Rc`). `Vec<Node>` is already an owned collection, but direct enum recursion is size-infinite unless boxed or otherwise hidden behind an indirection. Rust catches this during compilation.

## Shared ownership and cycles

A composite graph can use `Rc<RefCell<Node>>`; cycles require `Weak` to prevent leaks. A strict tree can keep ownership simple and does not need a graph library.

## Trade-offs

- Uniform traits enable operations and external plugins.
- Enums give exhaustive handling and no allocation for the inner variant.
- Dynamic dispatch may hide concrete performance costs.
- Traversal state should not be hidden in mutable interior state.

## Exercises

1. Add `name` and `count_entries` operations to a file system composite.
2. Implement a tree of expressions with addition and literals.
3. Compare enum and trait-object representations.
4. Prevent cycles in a graph-based composite.
5. Write a test for nested size calculation.

## Chapter summary

Composite makes leaves and containers support the same operation. Rust commonly uses enums for closed trees and trait objects or generics for open component families. Recursive ownership must be explicit and cycles must be designed deliberately.
