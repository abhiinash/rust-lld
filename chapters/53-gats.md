# Chapter 53

# Generic Associated Types

## Learning objectives
- understand associated types parameterized by lifetime or type;
- model lending iterators and families of values;
- distinguish GATs from ordinary associated types;
- identify stable Rust availability and API constraints;
- recognize design trade-offs.

## A lending view

GATs allow an associated type to depend on a method lifetime or generic parameter:

```rust
trait LendingRepository {
    type Row<'a> where Self: 'a;
    fn next_row<'a>(&'a mut self) -> Option<Self::Row<'a>>;
}
```

The associated type can borrow `&mut self`, which an ordinary associated type cannot express.

## Stable usage
nGATs have been stable since Rust 1.65. Complex bounds and associated-type projections can remain difficult. Prefer ordinary associated types until a lending relationship is necessary.

## Exercises
1. Add a GAT to a cursor that yields borrowed rows.
2. Explain the lifetime bound.
3. Compare GAT and `impl Iterator + '_`.
4. Identify whether a type owns or borrows the row.
5. Write a simple object without GAT and compare.

## Chapter summary

GATs allow associated types to vary by lifetime or generic parameter. They are established for lending APIs but do not replace ordinary associated types or iterator traits.
