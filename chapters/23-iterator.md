# Chapter 23

# Iterator: Separating Traversal from Collection

## Learning objectives
- use Rust's `Iterator` as an established traversal abstraction;
- choose owned, borrowed, and mutable iteration;
- build custom iterators;
- compose lazy transformations;
- use `IntoIterator` and double-ended/fused contracts.

## The data source that should not expose storage

A repository stores orders in a `Vec`, database, or stream. Callers need sequence and filtering, not storage implementation.

```rust
struct Repository { orders: Vec<u64> }

impl<'a> IntoIterator for &'a Repository {
    type Item = &'a u64;
    type IntoIter = std::slice::Iter<'a, u64>;
    fn into_iter(self) -> Self::IntoIter { self.orders.iter() }
}

fn main() {
    let repository = Repository { orders: vec![10, 20, 30] };
    let high: Vec<_> = (&repository).into_iter().filter(|&&value| value >= 20).copied().collect();
    assert_eq!(high, vec![20, 30]);
}
```

## Custom iterator

```rust
struct Counter { next: u32, end: u32 }

impl Iterator for Counter {
    type Item = u32;
    fn next(&mut self) -> Option<Self::Item> {
        if self.next < self.end { let value = self.next; self.next += 1; Some(value) } else { None }
    }
}

fn main() { assert_eq!(Counter { next: 2, end: 5 }.sum::<u32>(), 9); }
```

Once `next()` returns `None`, an iterator should normally remain exhausted. Implement `FusedIterator` to document that guarantee.

## Iterator adapters

Adapters can be lazy and allocation-free:

```rust
fn totals(values: &[u64]) -> u64 {
    values.iter().filter(|&&value| value > 10).map(|&value| value * 2).sum()
}
```

The sequence is not evaluated until `sum` consumes it.

## Borrowing and ownership

- `iter()` yields `&T`.
- `iter_mut()` yields `&mut T`.
- `into_iter()` yields `T` for owned collections.
- `Item = Result<T, E>` represents fallible traversal.

## Trade-offs

- Iterators hide collection shape.
- Lazy iteration may defer I/O or panic until consumption.
- Infinite iterators require `take` or a bounded consumer.
- Returning `impl Iterator` hides concrete adapters while preserving a small API.

## Exercises
1. Implement `OddNumbers`.
2. Add `FusedIterator` behavior.
3. Adapt a fallible database row stream.
4. Compare `.iter().cloned().collect()` and `.into_iter()`.
5. Explain one allocation avoided by an adapter chain.

## Chapter summary

Iterator is a first-class Rust abstraction, not a manually translated pattern. `Iterator`, `IntoIterator`, borrowing forms, and adapters separate traversal from storage. Define item ownership and exhaustion behavior explicitly.

## Further reading
- Gang of Four Iterator.
- Rust `Iterator` and `IntoIterator` documentation.
