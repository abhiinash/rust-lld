# Chapter 23

# Iterator: Separating Traversal from Collection

## Learning objectives

By the end of this chapter, you should be able to:

- Recognize iteration as an abstraction independent of the underlying collection.
- Explain the roles of Rust's `Iterator` and `IntoIterator` traits.
- Choose between owned, immutable borrowed, and mutable borrowed iteration.
- Implement a custom iterator and understand its exhaustion contract.
- Compose lazy iterator adapters into readable data-processing pipelines.
- Understand double-ended, fused, and exact-size iterator capabilities.
- Expose iteration from a custom type without exposing its internal storage.
- Evaluate the allocation, ownership, and performance implications of iterator-based designs.
- Represent fallible traversal using `Result` as an iterator item.

---

## 1. The data source that should not expose its storage

Imagine a system that stores orders in a repository. The repository might currently use a `Vec`, but a future implementation could retrieve orders from a database, a file, or another source.

Callers generally need to perform operations such as:

- Visit every order.
- Filter orders by a condition.
- Transform each order into another representation.
- Calculate a total.
- Stop after finding a matching order.

They do not necessarily need to know how the repository stores or retrieves its data.

A tightly coupled implementation might expose the internal vector directly:

```rust
struct Repository {
    orders: Vec<u64>,
}

impl Repository {
    fn orders(&self) -> &Vec<u64> {
        &self.orders
    }
}
```

This works, but it exposes more than callers require. They can now depend on the repository's specific collection type.

If the implementation changes from `Vec<u64>` to another storage mechanism, callers that explicitly depend on `Vec` may need to change as well.

A better interface can expose traversal rather than storage.

Rust provides two closely related traits for this purpose:

- `Iterator` describes an object that produces a sequence of values.
- `IntoIterator` describes a type that can be converted into an iterator.

The distinction matters because a collection, repository, or custom data source does not have to be an iterator itself to support iteration.

### Implementing `IntoIterator` for a borrowed repository

```rust
struct Repository {
    orders: Vec<u64>,
}

impl<'a> IntoIterator for &'a Repository {
    type Item = &'a u64;
    type IntoIter = std::slice::Iter<'a, u64>;

    fn into_iter(self) -> Self::IntoIter {
        self.orders.iter()
    }
}

fn main() {
    let repository = Repository {
        orders: vec![10, 20, 30],
    };

    let high: Vec<_> = (&repository)
        .into_iter()
        .filter(|&&value| value >= 20)
        .copied()
        .collect();

    assert_eq!(high, vec![20, 30]);
}
```

The implementation defines two associated types:

- `Item` is the type of each value produced by the iterator.
- `IntoIter` is the concrete iterator type returned by `into_iter()`.

Here, the repository is borrowed, so its iterator produces references to its orders.

The implementation delegates traversal to the slice iterator provided by the underlying vector.

Notice what the caller receives: an iterator over orders, not access to the repository's internal vector.

The caller can filter, transform, and collect the values without needing to know the storage implementation.

This is a small example of information hiding through an interface. The repository retains control over its representation while exposing a useful capability.

---

## 2. `Iterator` and `IntoIterator` are not the same trait

These traits are related, but they solve different problems.

### `Iterator`: producing the next item

The central method of the `Iterator` trait is:

```rust
fn next(&mut self) -> Option<Self::Item>;
```

An iterator maintains enough state to determine what item should be produced next.

Each call to `next()` returns one of two possibilities:

- `Some(value)` means another item was produced.
- `None` means no item is currently available.

A simplified iterator might look like this:

```rust
struct Counter {
    next: u32,
    end: u32,
}

impl Iterator for Counter {
    type Item = u32;

    fn next(&mut self) -> Option<Self::Item> {
        if self.next < self.end {
            let value = self.next;
            self.next += 1;
            Some(value)
        } else {
            None
        }
    }
}

fn main() {
    let mut counter = Counter {
        next: 2,
        end: 5,
    };

    assert_eq!(counter.next(), Some(2));
    assert_eq!(counter.next(), Some(3));
    assert_eq!(counter.next(), Some(4));
    assert_eq!(counter.next(), None);
}
```

The iterator stores its current position and advances that position as values are requested.

It does not need to produce all values in advance.

This is important: an iterator is a mechanism for producing a sequence, not necessarily a container holding that sequence.

### `IntoIterator`: converting a value into an iterator

A collection is not automatically an iterator.

For example, a vector contains elements, but it does not implement `Iterator` directly. Instead, it implements `IntoIterator` for different ownership forms.

Conceptually:

```rust
let values = vec![10, 20, 30];

let iterator = values.into_iter();
```

The call to `into_iter()` consumes the vector and returns an iterator that yields its elements by value.

Other implementations can borrow the collection instead.

This separation allows a type to provide multiple ways of iterating depending on how it is used.

### The relationship in a `for` loop

Rust's `for` loop uses `IntoIterator`.

For example:

```rust
let values = vec![10, 20, 30];

for value in values {
    println!("{value}");
}
```

Conceptually, the loop behaves like this:

```rust
let values = vec![10, 20, 30];
let mut iterator = IntoIterator::into_iter(values);

while let Some(value) = iterator.next() {
    println!("{value}");
}
```

This is a conceptual expansion of the loop, not a literal source transformation required by the compiler.

The important relationship is:

1. The loop obtains an iterator through `IntoIterator`.
2. It repeatedly calls `next()`.
3. It stops when `next()` returns `None`.

This explains why many Rust types can be used in `for` loops even though they are not themselves iterators.

---

## 3. The three ownership forms of collection iteration

One of the most important decisions in Rust iteration is deciding what happens to the elements being traversed.

The standard collection APIs commonly provide three forms:

- `iter()`
- `iter_mut()`
- `into_iter()`

They differ primarily in ownership and borrowing.

### 3.1 Immutable borrowing: `iter()`

```rust
let values = vec![10, 20, 30];

for value in values.iter() {
    println!("{value}");
}

println!("{values:?}");
```

`iter()` yields references:

```rust
Item = &T
```

The collection remains owned by the original variable.

The iterator only borrows its elements, so callers can inspect them without taking ownership.

Use this when:

- You only need to read values.
- The collection must remain available afterward.
- Multiple operations should inspect the same collection.
- You want to avoid cloning elements.

### 3.2 Mutable borrowing: `iter_mut()`

```rust
let mut values = vec![10, 20, 30];

for value in values.iter_mut() {
    *value *= 2;
}

assert_eq!(values, vec![20, 40, 60]);
```

`iter_mut()` yields mutable references:

```rust
Item = &mut T
```

The caller can modify the original elements without taking ownership of the collection.

Rust's borrowing rules still apply. While the mutable iterator is actively borrowing the collection, conflicting access to the same elements is not permitted.

Use this when:

- Existing elements need to be modified.
- The collection should retain ownership of its contents.
- Creating a second collection would be unnecessary.

### 3.3 Owned iteration: `into_iter()`

```rust
let values = vec![10, 20, 30];

for value in values.into_iter() {
    println!("{value}");
}
```

For an owned vector, `into_iter()` yields:

```rust
Item = T
```

The iterator takes ownership of the vector and produces its elements by value.

The original vector can no longer be used after it has been moved.

Use this when:

- The collection is no longer needed.
- Elements should be transferred into another owner.
- You want to consume values without cloning them.

### Comparing the three forms

| Method | Item type | Ownership behaviour | Typical use |
|---|---|---|---|
| `iter()` | `&T` | Immutable borrow | Reading |
| `iter_mut()` | `&mut T` | Mutable borrow | Modifying |
| `into_iter()` | `T` | Consumes owned collection | Transferring or consuming |

These are not merely three different syntaxes for the same operation. They express three different ownership decisions.

### A common source of confusion: `for value in collection`

The ownership behaviour of a `for` loop depends on the expression passed to it.

```rust
let values = vec![10, 20, 30];

for value in &values {
    println!("{value}");
}
```

This iterates over references.

```rust
let mut values = vec![10, 20, 30];

for value in &mut values {
    *value += 1;
}
```

This iterates over mutable references.

```rust
let values = vec![10, 20, 30];

for value in values {
    println!("{value}");
}
```

This consumes the vector and iterates over owned values.

The `for` loop is using `IntoIterator` in each case. The difference comes from which `IntoIterator` implementation is selected for the expression.

---

## 4. Building custom iterators

Standard collections already provide iterators, but application-specific types may need their own traversal logic.

A custom iterator is useful when:

- Values are generated rather than stored.
- The source has a special traversal order.
- Data should be retrieved incrementally.
- The caller should not need to understand the source's internal representation.

The `Counter` from the previous section is a simple example.

Let's examine its implementation more closely.

```rust
struct Counter {
    next: u32,
    end: u32,
}

impl Iterator for Counter {
    type Item = u32;

    fn next(&mut self) -> Option<Self::Item> {
        if self.next < self.end {
            let value = self.next;
            self.next += 1;
            Some(value)
        } else {
            None
        }
    }
}
```

There are three important design decisions here.

**First: the iterator owns its traversal state.**

The `next` field identifies the next value to produce. The iterator does not need an external index variable.

**Second: `Item` defines the output type.**

The iterator produces `u32` values. It does not borrow them from another collection.

**Third: `Option` represents the end of the sequence.**

The caller does not need to know the counter's upper bound. It simply requests values until the iterator returns `None`.

### Consuming a custom iterator

The standard library provides many methods on `Iterator` that consume the iterator.

For example:

```rust
fn main() {
    let total: u32 = Counter {
        next: 2,
        end: 5,
    }
    .sum();

    assert_eq!(total, 9);
}
```

The `sum()` method repeatedly requests items and combines them.

The caller does not need to write a loop or know how the counter generates values.

This is one of the major benefits of implementing `Iterator`: a custom data source immediately gains access to a large ecosystem of standard iterator operations.

### Iterator state and correctness

A custom iterator must maintain a consistent internal state.

Consider these questions when implementing one:

- What is the first item?
- What state changes after an item is returned?
- What happens at the boundary?
- Can the iterator produce duplicate values accidentally?
- Can it skip values?
- Can arithmetic overflow?
- Can it safely be called after exhaustion?

For the simple counter, the boundary condition is `self.next < self.end`. The produced range is therefore half-open: it includes the starting value and excludes the ending value.

For `Counter { next: 2, end: 5 }`, the sequence is:

\[
2,\ 3,\ 4
\]

The implementation should also avoid arithmetic that can overflow. In this example, incrementing happens only while `next < end`, and both values are `u32`. Since `next` is strictly below `end`, incrementing it cannot exceed `u32::MAX` in a valid state.

That reasoning is part of implementing a correct iterator, not just satisfying the compiler.

---

## 5. Iterator exhaustion and the `FusedIterator` contract

An iterator returns `None` when it has no next item.

However, the base `Iterator` trait does not guarantee that every iterator will continue returning `None` after the first `None`.

An unusual iterator could temporarily return `None` and later produce another value.

For most ordinary iterators, this is not the intended behaviour. Once the sequence is exhausted, it should remain exhausted.

Rust provides the `FusedIterator` marker trait to express this stronger guarantee.

### A fused counter

```rust
use std::iter::FusedIterator;

struct Counter {
    next: u32,
    end: u32,
}

impl Iterator for Counter {
    type Item = u32;

    fn next(&mut self) -> Option<Self::Item> {
        if self.next < self.end {
            let value = self.next;
            self.next += 1;
            Some(value)
        } else {
            None
        }
    }
}

impl FusedIterator for Counter {}
```

The implementation of `FusedIterator` has no additional methods.

It communicates a behavioural guarantee:

> Once this iterator returns `None`, every subsequent call to `next()` will also return `None`.

Our counter satisfies that guarantee because its state never moves backwards after exhaustion.

### Why this contract matters

Iterator consumers can sometimes benefit from knowing that exhaustion is permanent.

It also makes the iterator's behaviour easier to reason about.

However, do not implement `FusedIterator` merely because an iterator currently appears to behave that way in a simple test. Its implementation is a promise about all valid states and calls.

The distinction is:

- `Iterator` requires the `next()` interface and its basic semantics.
- `FusedIterator` promises permanent exhaustion after the first `None`.

---

## 6. Iterator adapters: composing operations

A major strength of Rust iterators is the ability to compose transformations.

An iterator adapter takes an iterator and produces another iterator.

Common adapters include:

| Adapter | Purpose |
|---|---|
| `map()` | Transform each item |
| `filter()` | Keep items satisfying a condition |
| `filter_map()` | Filter and transform in one operation |
| `flat_map()` | Transform each item into an iterable sequence and flatten the results |
| `take()` | Consume at most a specified number of items |
| `skip()` | Ignore a specified number of initial items |
| `enumerate()` | Pair each item with its index |
| `zip()` | Combine items from two iterators |
| `inspect()` | Observe items without changing them |
| `chain()` | Continue one iterator with another |
| `rev()` | Reverse traversal when supported |

These adapters allow traversal logic to be expressed as a sequence of operations.

### Example: filtering and transforming order values

```rust
fn totals(values: &[u64]) -> u64 {
    values
        .iter()
        .filter(|&&value| value > 10)
        .map(|&value| value * 2)
        .sum()
}

fn main() {
    let values = [5, 10, 15, 20];

    assert_eq!(totals(&values), 70);
}
```

Let's follow the sequence:

1. `iter()` creates an iterator over references to the array's values.
2. `filter()` retains values greater than 10.
3. `map()` multiplies each retained value by 2.
4. `sum()` consumes the resulting iterator and calculates the total.

The retained values are:

\[
15,\ 20
\]

After transformation:

\[
30,\ 40
\]

The result is:

\[
30 + 40 = 70
\]

Notice that no intermediate vector is created between filtering and mapping.

### Laziness: adapters do not immediately process everything

Iterator adapters are generally lazy.

Calling `map()` does not immediately apply the transformation to every item. It constructs another iterator that knows how to perform the transformation when values are requested.

Consider:

```rust
let values = [1, 2, 3];

let doubled = values.iter().map(|value| {
    println!("Processing {value}");
    value * 2
});
```

At this point, the mapping operation has been described, but the iterator has not been consumed. The closure has not yet processed the values.

Now:

```rust
let result: Vec<_> = doubled.collect();
```

The consumer requests the items, causing the mapping closure to execute.

This separation between describing a transformation and executing it is called *lazy evaluation*.

### Adapters versus consumers

It is useful to distinguish two categories of iterator methods.

**Adapters** produce another iterator:

- `map`
- `filter`
- `take`
- `skip`
- `enumerate`
- `zip`
- `flat_map`

**Consumers** use up the iterator to produce a final result or side effect:

- `collect`
- `sum`
- `count`
- `fold`
- `for_each`
- `find`
- `any`
- `all`
- `min`
- `max`

A chain of adapters can be composed before a consumer executes it.

This distinction is central to understanding Rust's iterator model.

### A pipeline is not automatically an allocation

Consider:

```rust
let total: u64 = values
    .iter()
    .filter(|&&value| value > 10)
    .map(|&value| value * 2)
    .sum();
```

The adapters do not need to allocate separate collections for each transformation.

The iterator chain describes how to obtain the next transformed value. The final consumer drives the chain.

However, do not conclude that every iterator operation is allocation-free.

For example:

```rust
let doubled: Vec<_> = values
    .iter()
    .map(|value| value * 2)
    .collect();
```

Here, `collect()` creates a `Vec`, which needs storage for its elements.

The distinction is:

- Composing adapters usually does not allocate intermediate collections.
- Collecting into a collection may allocate storage for the final result.
- Individual adapters or consumers may have their own implementation-specific costs.

This is why saying that iterator chains are allocation-free without qualification is inaccurate.

---

## 7. Useful iterator operations in real applications

Iterator adapters become particularly useful when processing application data.

### `filter_map`: filtering and transforming together

Suppose a system receives optional values and needs to keep only the values that exist.

```rust
let values = [Some(10), None, Some(30), None, Some(50)];

let present: Vec<i32> = values
    .iter()
    .filter_map(|value| *value)
    .collect();

assert_eq!(present, vec![10, 30, 50]);
```

`filter_map()` combines filtering and transformation.

For each item, the closure returns:

- `Some(value)` to retain a transformed value.
- `None` to discard the item.

This is useful when converting partially valid input into a sequence of usable values.

### `enumerate`: retaining position information

```rust
let names = ["Ada", "Grace", "Linus"];

for (index, name) in names.iter().enumerate() {
    println!("{index}: {name}");
}
```

`enumerate()` adds an index to every item.

It is useful for:

- Numbered output.
- Position-aware validation.
- Reporting which record failed.
- Associating values with their traversal positions.

The index is a `usize`, and it represents the number of items already yielded by that iterator.

### `zip`: combining two sequences

```rust
let names = ["Ada", "Grace", "Linus"];
let scores = [95, 98, 91];

let results: Vec<_> = names
    .iter()
    .zip(scores.iter())
    .collect();

assert_eq!(
    results,
    vec![
        (&"Ada", &95),
        (&"Grace", &98),
        (&"Linus", &91),
    ]
);
```

`zip()` pairs corresponding elements.

It stops when either iterator is exhausted. It does not require both iterators to have equal lengths.

This matters when combining data from independently produced sequences.

### `flat_map`: flattening nested sequences

Suppose each order contains multiple item quantities.

```rust
let orders = vec![
    vec![2, 3],
    vec![5],
    vec![1, 4],
];

let quantities: Vec<_> = orders
    .iter()
    .flat_map(|order| order.iter())
    .copied()
    .collect();

assert_eq!(quantities, vec![2, 3, 5, 1, 4]);
```

`flat_map()` transforms each outer item into an iterator and flattens the resulting sequences into one traversal.

This is useful for nested collections, grouped records, and hierarchical data.

### `fold`: maintaining an accumulated result

`sum()` is convenient for simple addition, but some calculations need custom accumulation logic.

```rust
let values = [1, 2, 3, 4];

let product = values
    .iter()
    .fold(1, |accumulator, value| accumulator * value);

assert_eq!(product, 24);
```

`fold()` receives an initial accumulator and a closure that updates it for each item.

Conceptually:

\[
a_{next} = f(a_{current}, item)
\]

It can implement totals, products, summaries, stateful calculations, and many other reductions.

---

## 8. Double-ended iterators

Some iterators can traverse from both ends.

Rust represents this capability through the `DoubleEndedIterator` trait.

A slice iterator is a common example:

```rust
let values = [10, 20, 30, 40];

let mut iterator = values.iter();

assert_eq!(iterator.next(), Some(&10));
assert_eq!(iterator.next_back(), Some(&40));
assert_eq!(iterator.next(), Some(&20));
assert_eq!(iterator.next_back(), Some(&30));
assert_eq!(iterator.next(), None);
```

The iterator can produce items from the front using `next()` and from the back using `next_back()`.

This enables operations such as:

```rust
let values = [10, 20, 30, 40];

let reversed: Vec<_> = values.iter().rev().copied().collect();

assert_eq!(reversed, vec![40, 30, 20, 10]);
```

`rev()` requires an iterator that supports double-ended traversal.

### Why this capability is useful

A double-ended iterator can support:

- Reverse traversal without creating a reversed copy first.
- Processing values from either boundary.
- Algorithms that consume elements from both ends.
- Efficient traversal of collections with known front and back positions.

Not every iterator can support this.

A database cursor, network stream, or generated sequence may only be able to move forward. The ability to traverse backwards depends on the underlying source.

The trait communicates that capability rather than assuming every iterator can reverse itself.

---

## 9. Exact-size iterators

Some iterators know exactly how many items remain.

Rust provides the `ExactSizeIterator` trait for this capability.

For example:

```rust
let values = [10, 20, 30];

let iterator = values.iter();

assert_eq!(iterator.len(), 3);
```

An exact-size iterator guarantees that its `len()` reports the exact number of remaining items.

This is stronger than the general `Iterator::size_hint()` method.

### `size_hint()`

Every iterator can provide a size hint:

```rust
let values = [10, 20, 30];

let iterator = values.iter();

assert_eq!(iterator.size_hint(), (3, Some(3)));
```

The result contains:

- A lower bound on the number of remaining items.
- An optional upper bound.

For an exact-size iterator, both bounds are equal.

For an iterator that cannot know its final length, the upper bound may be `None`.

Size hints can help consumers choose efficient allocation strategies, but a size hint is not automatically an exact count.

This distinction matters when writing custom iterators or building data-processing abstractions.

---

## 10. Returning iterators from functions

A function does not always need to return a concrete iterator type.

Rust supports opaque return types through `impl Iterator`.

For example:

```rust
fn high_values(values: &[u64]) -> impl Iterator<Item = u64> + '_ {
    values
        .iter()
        .filter(|&&value| value >= 20)
        .copied()
}

fn main() {
    let values = [10, 20, 30, 40];

    let result: Vec<_> = high_values(&values).collect();

    assert_eq!(result, vec![20, 30, 40]);
}
```

The function exposes the behaviour and item type of its iterator without exposing the complete concrete adapter type.

The return type tells the caller:

- The result implements `Iterator`.
- It produces `u64` values.
- It borrows data for a lifetime related to the input reference.

The `+'_` lifetime communicates that the returned iterator may contain references whose validity depends on the borrowed input.

### Why hide the concrete iterator type?

Consider the implementation:

```rust
values
    .iter()
    .filter(|&&value| value >= 20)
    .copied()
```

The actual type is composed from multiple iterator adapter types.

Exposing that concrete type would make the function signature unnecessarily complicated and couple callers to the exact implementation.

With `impl Iterator`, the implementation can change its internal adapter composition while retaining the same public return contract, provided the returned concrete type still satisfies the declared bounds.

### The limitation of `impl Iterator`

An `impl Iterator` return type represents one concrete hidden type for a given function instantiation.

It does not mean the function can return unrelated iterator types from different branches without additional design.

For example, if two branches produce different concrete iterator types, the compiler cannot simply treat both as the same opaque return type.

Possible solutions include:

- Restructuring the implementation so both branches produce the same iterator type.
- Using an enum that represents the alternatives.
- Returning a boxed trait object such as `Box<dyn Iterator<Item = T> + '_>` when runtime polymorphism is appropriate.

Boxing a trait object introduces dynamic dispatch and typically a heap allocation for the boxed iterator object. It should be a deliberate choice rather than an automatic response to every complicated return type.

---

## 11. Fallible iteration: when an item can fail

Not every traversal produces a valid value every time.

Consider reading database records. A query may produce rows successfully, but an individual row may fail to decode.

An iterator can represent this by using `Result` as its item type:

```rust
Iterator<Item = Result<Row, DatabaseError>>
```

Each call to `next()` can then produce:

- `Some(Ok(row))` when a row is available.
- `Some(Err(error))` when retrieving or decoding an item fails.
- `None` when traversal has ended.

This separates two different conditions:

**An item-level error:** the iterator produced an error value.

**End of iteration:** the iterator has no more items.

They are not the same thing.

### Collecting fallible results

Rust provides a useful interaction between iterators and `Result`:

```rust
let rows: Vec<Result<u32, &'static str>> = vec![
    Ok(10),
    Ok(20),
    Ok(30),
];

let decoded: Result<Vec<u32>, &str> = rows.into_iter().collect();

assert_eq!(decoded, Ok(vec![10, 20, 30]));
```

When collecting an iterator of `Result<T, E>` into `Result<Vec<T>, E>`, the operation succeeds if every item is successful. An error causes collection to return that error instead of a successful vector.

This gives a concise way to collect a sequence of fallible operations.

### Choosing an error strategy

There are different ways to handle failures during traversal:

- Stop at the first error.
- Preserve errors as individual items.
- Skip invalid records when the domain explicitly permits it.
- Collect valid values and errors separately.
- Retry a failed operation where retrying is safe.

The right approach depends on the semantics of the data source.

Do not silently discard errors merely to make an iterator chain shorter. A database decoding failure and an absent optional value represent different conditions and should usually be modelled differently.

### Lazy I/O and deferred failures

An iterator backed by a file, database cursor, or network source may perform work as items are requested.

That means creating the iterator does not necessarily mean the underlying operation has already completed.

An error may occur during consumption rather than during iterator construction.

This is one reason fallible iterators are useful: they allow errors to be represented at the point where the corresponding item is requested.

---

## 12. Iterators as an abstraction boundary

The repository example from the beginning can now be understood more clearly.

A repository does not need to expose its internal collection. It can expose a traversal interface.

That distinction can become valuable as the implementation evolves.

For example, a repository might begin with:

```rust
struct Repository {
    orders: Vec<u64>,
}
```

Later, it might use a different internal representation.

The public iteration contract could remain conceptually the same:

- Callers request an iterator.
- The iterator yields order values or references.
- Callers compose operations over that sequence.
- The repository controls how values are obtained.

This does not mean every repository should expose its entire contents through an iterator.

A database repository may need pagination, query parameters, transaction boundaries, or asynchronous retrieval. A plain synchronous iterator may not express those requirements adequately.

The abstraction is useful when the sequence itself is the important interface. It is not a universal replacement for every collection or query API.

### A design consideration: borrowed versus owned output

A repository that yields `&Order` exposes references tied to the repository's lifetime.

This can be efficient when the data is already stored in memory.

A repository that yields owned `Order` values may be more appropriate when:

- Values are retrieved from an external source.
- The caller should own each result independently.
- The source cannot provide stable references.
- Data is decoded or constructed during traversal.

The output type is therefore an architectural decision.

It determines how callers can retain values, how long those values remain valid, and who is responsible for their eventual destruction.

---

## 13. Performance and allocation considerations

Iterator chains are often associated with efficient Rust code, but the reason is more specific than simply saying that iterators are fast.

Several properties contribute to their usefulness.

### No required intermediate collections

A sequence of adapters can process items incrementally without constructing a vector after every operation.

For example:

```rust
let total: u64 = values
    .iter()
    .filter(|&&value| value > 10)
    .map(|&value| value * 2)
    .sum();
```

This can process each item through the chain and accumulate the result.

No intermediate vector is required by this expression.

### Lazy processing

A consumer can stop early.

```rust
let first_large = values
    .iter()
    .find(|&&value| value > 100);
```

The search does not need to inspect every element once a match is found.

Similarly:

```rust
let first_five: Vec<_> = values.iter().take(5).collect();
```

Only the requested prefix needs to be consumed.

This is especially useful when processing large or potentially unbounded sequences.

### Compiler optimization

Iterator adapters are frequently implemented using ordinary generic code. The compiler can often inline adapter operations and optimize the resulting loops.

This is one reason idiomatic iterator pipelines can perform comparably to hand-written loops.

However, performance depends on the concrete operations, data source, compiler optimizations, and workload.

An iterator chain is not automatically faster than a loop. Measure when performance matters.

### Allocation still exists when requested

This operation creates a new vector:

```rust
let doubled: Vec<_> = values
    .iter()
    .map(|value| value * 2)
    .collect();
```

The iterator adapters do not create intermediate collections, but `collect()` needs storage for the final vector.

Likewise, an iterator backed by a database or network connection may involve I/O, buffering, decoding, and other costs.

The iterator abstraction does not erase the cost of its underlying source.

---

## 14. Common mistakes and design limitations

### Mistake 1: Cloning everything to avoid borrowing

```rust
let copied: Vec<_> = values.iter().cloned().collect();
```

This creates owned copies of the elements.

Sometimes that is exactly what the caller needs. But it is wasteful when the caller only wants to inspect the original values.

Prefer borrowing when ownership is unnecessary.

### Mistake 2: Consuming a collection accidentally

```rust
for value in values {
    println!("{value}");
}
```

This consumes an owned collection.

If the collection must be used afterward, iterate over a reference:

```rust
for value in &values {
    println!("{value}");
}
```

The difference is an ownership decision, not merely a stylistic preference.

### Mistake 3: Assuming adapters execute immediately

```rust
let transformed = values.iter().map(|value| value * 2);
```

This creates an iterator pipeline. It does not produce a completed collection.

A consumer such as `collect()`, `sum()`, or `for_each()` must drive the iterator.

### Mistake 4: Collecting unnecessarily

```rust
let filtered: Vec<_> = values
    .iter()
    .filter(|&&value| value > 10)
    .copied()
    .collect();

let total: u64 = filtered.iter().sum();
```

If the only requirement is a total, the intermediate vector is unnecessary:

```rust
let total: u64 = values
    .iter()
    .filter(|&&value| value > 10)
    .copied()
    .sum();
```

Collect only when a materialized collection is actually needed.

### Mistake 5: Assuming every iterator is finite

An iterator may represent an unbounded sequence.

A consumer such as `collect()` or `sum()` may never finish if the iterator never ends.

Use a bound when working with an unbounded source:

```rust
let first_ten: Vec<_> = (0..)
    .take(10)
    .collect();
```

The `take()` adapter limits how many items are requested.

### Mistake 6: Treating `None` as a permanent guarantee

The base `Iterator` contract does not itself guarantee permanent exhaustion.

If permanent exhaustion is important to the interface, implement `FusedIterator` only when that guarantee is genuinely satisfied.

### Mistake 7: Hiding an expensive operation behind an innocent-looking iterator

An iterator may perform file access, database queries, network reads, or decoding while being consumed.

The syntax of an iterator chain does not tell you whether its source is cheap.

Document important side effects and error behaviour in the API.

---

## 15. When to use iterators and when not to

### Use iterators when:

- A caller needs to traverse a sequence without depending on its storage.
- Data should be processed incrementally.
- Transformations can be composed naturally.
- A custom type can expose a useful sequence of values.
- A consumer may stop early.
- Intermediate collections would be unnecessary.
- Ownership and borrowing can be expressed clearly through the item type.

### Consider another abstraction when:

- The operation needs random access rather than sequential traversal.
- The caller needs repeated queries with different filters or sort orders.
- The source is asynchronous and requires an asynchronous stream abstraction.
- Pagination, transactions, or query execution need explicit control.
- The iterator would hide significant side effects or resource-management requirements.
- A collection is needed because values must be retained, indexed, or revisited.

An iterator describes traversal. It does not automatically provide random access, asynchronous execution, persistence, or query optimisation.

Choose the abstraction that expresses the actual capabilities of the source.

---

## 16. Exercises

### Exercise 1: Implement `OddNumbers`

Implement a custom iterator that produces odd numbers between a starting value and an ending boundary.

Requirements:

- Use an internal field to track the next value.
- Return `None` after the boundary.
- Implement `Iterator<Item = u32>`.
- Test the sequence with several boundary conditions.

Consider what should happen when the starting value is already even.

### Exercise 2: Add `FusedIterator` behaviour

Extend your custom iterator so that once it returns `None`, all future calls also return `None`.

Implement `FusedIterator` and explain why your implementation satisfies its contract.

### Exercise 3: Adapt a fallible database row stream

Imagine a database iterator that yields:

```rust
Result<Row, DatabaseError>
```

Explain how you would:

- Process each successful row.
- Stop when the first error occurs.
- Preserve errors as individual items.
- Collect all successful rows into a vector when no error occurs.

### Exercise 4: Compare cloning and consuming

Compare:

```rust
let copied: Vec<_> = values.iter().cloned().collect();
```

with:

```rust
let owned: Vec<_> = values.into_iter().collect();
```

Explain:

- Which operation borrows the original collection.
- Which operation consumes it.
- When cloning is necessary.
- Why cloning is not automatically equivalent to transferring ownership.

### Exercise 5: Identify unnecessary allocations

Consider:

```rust
let filtered: Vec<_> = values
    .iter()
    .filter(|&&value| value > 10)
    .copied()
    .collect();

let total: u64 = filtered.iter().sum();
```

Rewrite the expression without constructing the intermediate vector.

Explain which operation in the original version required the allocation.

### Exercise 6: Build a repository iterator

Create a repository that stores a collection of records.

Implement `IntoIterator` for a borrowed repository so that callers can traverse its records without accessing the internal collection.

Then explain how the design would change if the repository needed to yield owned records instead.

### Exercise 7: Explore double-ended traversal

Use a collection iterator to consume values from both ends.

Demonstrate:

- Calling `next()`.
- Calling `next_back()`.
- Reversing traversal with `rev()`.
- What happens when both ends meet.

Explain why this capability cannot be assumed for every iterator.

### Exercise 8: Compare an iterator pipeline with a loop

Implement the same filtering and transformation operation using:

1. A `for` loop.
2. An iterator chain.

Compare their readability, allocation behaviour, and control flow.

Do not assume one is faster merely because it uses iterator adapters.

### Exercise 9: Design a bounded generator

Create an iterator that represents a potentially unbounded sequence, then use `take()` to consume only a fixed number of items.

Explain why an unbounded iterator should not be passed to an operation that expects to consume the entire sequence.

### Exercise 10: Design a fallible traversal API

Design an iterator interface for a source that may fail while retrieving each item.

Explain:

- The iterator's associated `Item` type.
- How errors differ from exhaustion.
- Whether the source should stop permanently after an error.
- How the caller can choose between fail-fast collection and item-by-item error handling.

---

## Chapter summary

Rust's iterator system separates the process of traversing values from the structure that stores or generates them.

The `Iterator` trait defines how an iterator produces its next item through `next()`. The `IntoIterator` trait allows a type to provide an iterator, which is why collections and custom types can be used in `for` loops without implementing `Iterator` directly.

The ownership form of iteration matters:

- `iter()` yields immutable references.
- `iter_mut()` yields mutable references.
- `into_iter()` consumes an owned collection and yields owned values.

Custom iterators can represent generated sequences, specialised traversal orders, or data sources whose storage should remain hidden. Their correctness depends on maintaining consistent traversal state and respecting the `Iterator` contract.

Iterator adapters such as `map`, `filter`, `take`, `zip`, and `flat_map` compose lazy transformations. Consumers such as `collect`, `sum`, and `fold` drive those transformations and produce results.

Additional traits express stronger capabilities:

- `DoubleEndedIterator` supports traversal from both ends.
- `ExactSizeIterator` promises an exact remaining length.
- `FusedIterator` promises that exhaustion is permanent after the first `None`.

Finally, an iterator's item type can represent more than ordinary values. `Result<T, E>` allows a traversal to report errors while distinguishing a failed item from the end of the sequence.

The central design principle is that **a type should expose the traversal capability its callers need without unnecessarily exposing how its data is stored**.

---

## Further reading

- [The Rust Standard Library: `Iterator`](https://doc.rust-lang.org/std/iter/trait.Iterator.html)
- [The Rust Standard Library: `IntoIterator`](https://doc.rust-lang.org/std/iter/trait.IntoIterator.html)
- [The Rust Standard Library: `DoubleEndedIterator`](https://doc.rust-lang.org/std/iter/trait.DoubleEndedIterator.html)
- [The Rust Standard Library: `ExactSizeIterator`](https://doc.rust-lang.org/std/iter/trait.ExactSizeIterator.html)
- [The Rust Standard Library: `FusedIterator`](https://doc.rust-lang.org/std/iter/trait.FusedIterator.html)
- [The Rust Book: Processing a Series of Items with Iterators](https://doc.rust-lang.org/book/ch13-02-iterators.html)
- *Design Patterns: Elements of Reusable Object-Oriented Software* — Iterator pattern, Gang of Four.