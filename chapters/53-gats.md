# Chapter 53

# Generic Associated Types

## Learning objectives

By the end of this chapter, you should be able to:

- understand associated types parameterized by lifetimes or other generic parameters;
- distinguish Generic Associated Types (GATs) from ordinary associated types;
- explain why some borrowing APIs cannot be expressed cleanly using ordinary associated types;
- model lending iterators, cursors, and repositories;
- understand the role of lifetime bounds on generic associated types;
- recognise stable Rust support and important API constraints;
- evaluate when a GAT improves an abstraction and when a conventional associated type is sufficient.

## 1. The problem: associated types that cannot express every relationship

Associated types allow a trait to specify a type that its implementation must provide.

Consider a simple repository:

```rust
trait Repository {
    type Item;

    fn get(&self, id: u64) -> Option<Self::Item>;
}
```

An implementation chooses what `Item` means:

```rust
struct User {
    id: u64,
    name: String,
}

struct UserRepository {
    users: Vec<User>,
}

impl Repository for UserRepository {
    type Item = User;

    fn get(&self, id: u64) -> Option<Self::Item> {
        self.users
            .iter()
            .find(|user| user.id == id)
            .cloned()
    }
}
```

This works, but notice that `get()` returns an owned `User`. The repository clones the matching value.

What if we want to return a reference instead?

We might try to define:

```rust
trait Repository {
    type Item;

    fn get(&self, id: u64) -> Option<&Self::Item>;
}
```

This is not the same as the original trait. The returned reference is tied to the lifetime of the borrow of `self`, and the method signature expresses that relationship through lifetime elision.

However, an ordinary associated type cannot itself vary according to that method's borrow lifetime.

For example, we cannot declare an ordinary associated type that means:

- when the repository is borrowed for lifetime `'a`, its item type is `&'a User`;
- when it is borrowed for another lifetime, its item type uses that other lifetime.

The associated type is selected once for the implementation. It cannot independently change for each borrow.

This limitation becomes important when designing lending APIs, where the value returned by a method is allowed to borrow from the object being called.

## 2. What are Generic Associated Types?

Generic Associated Types allow an associated type to have its own generic parameters.

Those parameters can include:

- lifetimes;
- ordinary types;
- const generics.

Instead of declaring:

```rust
trait Example {
    type Item;
}
```

we can declare:

```rust
trait Example {
    type Item<'a>;
}
```

Now the associated type can depend on the lifetime supplied to it.

A GAT is effectively a family of related types rather than one fixed type.

For example:

```rust
trait LendingRepository {
    type Row<'a>
    where
        Self: 'a;

    fn next_row<'a>(&'a mut self) -> Option<Self::Row<'a>>;
}
```

The associated type `Row<'a>` can represent a row borrowed for the lifetime of the mutable borrow of the repository.

The bound:

```rust
where
    Self: 'a;
```

states that `Self` must outlive `'a`.

This is important because the associated type is allowed to contain references whose validity depends on the repository remaining alive for that lifetime.

### Ordinary associated type versus GAT

| Ordinary associated type | Generic associated type |
|---|---|
| Defines one associated type per implementation | Defines a family of associated types |
| Cannot vary by a method's borrow lifetime | Can depend on a lifetime parameter |
| Suitable for fixed implementation-specific types | Suitable for lifetime-dependent or type-dependent relationships |
| Simpler trait signatures | More expressive trait signatures |

GATs do not replace ordinary associated types. They extend what associated types can express.

Use an ordinary associated type when the implementation always provides the same type. Introduce a GAT when the associated type genuinely needs to vary with a generic parameter.

## 3. The lending pattern

One of the most important applications of GATs is the lending pattern.

A lending API returns a value that borrows from the object on which the method was called.

Consider a cursor that reads data from an internal buffer.

A conventional iterator has this general structure:

```rust
trait Iterator {
    type Item;

    fn next(&mut self) -> Option<Self::Item>;
}
```

The associated type `Item` is fixed for the iterator implementation.

That is fine for many iterators:

- an iterator that returns owned integers;
- an iterator that returns owned strings;
- an iterator that returns shared references with a lifetime tied to the underlying collection.

But there is a more restrictive case: what if each call to `next()` must return a mutable reference whose lifetime is tied to that particular borrow of the iterator?

An ordinary `Iterator` cannot express that relationship through its fixed `Item` associated type.

A lending iterator can.

### The lending iterator trait

```rust
trait LendingIterator {
    type Item<'a>
    where
        Self: 'a;

    fn next<'a>(&'a mut self) -> Option<Self::Item<'a>>;
}
```

The method borrows the iterator mutably for `'a`.

The returned item can use that same lifetime.

This means the item may borrow from the iterator itself.

### Why is this useful?

Imagine an iterator that returns mutable windows into a slice.

```rust
use std::marker::PhantomData;

trait LendingIterator {
    type Item<'a>
    where
        Self: 'a;

    fn next<'a>(&'a mut self) -> Option<Self::Item<'a>>;
}

struct WindowsMut<'data, T> {
    slice: &'data mut [T],
    width: usize,
    position: usize,
    marker: PhantomData<T>,
}

impl<'data, T> WindowsMut<'data, T> {
    fn new(slice: &'data mut [T], width: usize) -> Self {
        Self {
            slice,
            width,
            position: 0,
            marker: PhantomData,
        }
    }
}

impl<'data, T> LendingIterator for WindowsMut<'data, T> {
    type Item<'a> = &'a mut [T]
    where
        Self: 'a;

    fn next<'a>(&'a mut self) -> Option<Self::Item<'a>> {
        let start = self.position;
        let end = start.checked_add(self.width)?;

        if end > self.slice.len() {
            return None;
        }

        self.position += 1;

        Some(&mut self.slice[start..end])
    }
}
```

The important part is:

```rust
type Item<'a> = &'a mut [T]
where
    Self: 'a;
```

Each returned window is a mutable slice borrowed for the lifetime of the current mutable borrow of the iterator.

The iterator cannot safely be borrowed again while a previous returned mutable window is still in use.

This is exactly the behaviour we want: the API prevents overlapping mutable access through successive calls while an earlier result is still alive.

The example demonstrates the lending relationship rather than a complete production iterator API. A production implementation would also need to decide how it handles zero-width windows, step sizes, and other iteration policies.

## 4. Why an ordinary iterator cannot express this

Let's examine the difference more carefully.

An ordinary iterator declares:

```rust
trait Iterator {
    type Item;

    fn next(&mut self) -> Option<Self::Item>;
}
```

Suppose we try to make `Item` a mutable reference:

```rust
type Item = &mut [T];
```

Which lifetime should that reference have?

It cannot simply be tied to each individual call to `next()`, because `Item` is a fixed associated type. It has no method-specific lifetime parameter.

A reference could instead be tied to the lifetime of the original underlying collection. But that would be a different relationship: the reference would be tied to the collection's lifetime, not to each mutable borrow of the iterator.

The distinction matters.

### Ordinary iterator

The associated item type is fixed:

```text
Iterator
   |
   +-- Item = one fixed type
```

### Lending iterator

The associated item type varies with the borrow:

```text
LendingIterator
   |
   +-- Item<'a> = type for borrow lifetime 'a
   |
   +-- Item<'b> = type for borrow lifetime 'b
```

The second design can express a result whose validity depends on the current borrow of the iterator.

This is the core reason GATs are valuable for lending APIs.

## 5. A lending repository

Let's return to the repository example.

Suppose we have a collection of users:

```rust
struct User {
    id: u64,
    name: String,
}

struct UserRepository {
    users: Vec<User>,
    position: usize,
}
```

A repository can expose the next user's name as a borrowed string:

```rust
trait LendingRepository {
    type Row<'a>
    where
        Self: 'a;

    fn next_row<'a>(&'a mut self) -> Option<Self::Row<'a>>;
}
```

An implementation could define:

```rust
impl LendingRepository for UserRepository {
    type Row<'a> = &'a str
    where
        Self: 'a;

    fn next_row<'a>(&'a mut self) -> Option<Self::Row<'a>> {
        let user = self.users.get(self.position)?;
        self.position += 1;

        Some(user.name.as_str())
    }
}
```

The returned string slice borrows from a user stored inside the repository.

The method's mutable borrow of `self` is what establishes the lifetime of that returned reference.

This example also illustrates an important distinction: the repository owns the users, but the returned row does not own a new copy of the user's name.

It borrows existing data.

For a real repository, the design would also need to account for mutation, deletion, concurrent access, and how the cursor's position is managed.

### Why not clone the row?

Cloning could be perfectly reasonable for a small value or when the caller needs independent ownership.

However, borrowing can be preferable when:

- the data is large;
- copying is expensive;
- the caller only needs temporary access;
- the API wants to avoid allocating a new owned value for every operation.

GATs make this borrowing relationship expressible in the trait itself.

## 6. GATs are not limited to lifetimes

Although lending APIs are a particularly useful application, GATs can also depend on other generic parameters.

For example:

```rust
trait Converter {
    type Output<T>;

    fn convert<T>(&self, value: T) -> Self::Output<T>;
}
```

An implementation could choose an output type based on the input type:

```rust
struct IdentityConverter;

impl Converter for IdentityConverter {
    type Output<T> = T;

    fn convert<T>(&self, value: T) -> Self::Output<T> {
        value
    }
}
```

Here, `Output<T>` is an associated type family.

The example is deliberately simple. Its purpose is to show that the generic parameter does not have to be a lifetime.

A more useful application might define a family of container types, query results, or representations based on a supplied type.

GATs can also use const generic parameters, although such designs are more specialised.

## 7. GAT lifetime bounds

You will often encounter a declaration like:

```rust
type Item<'a>
where
    Self: 'a;
```

This deserves attention.

The bound:

```rust
Self: 'a
```

means that the implementing type must outlive the lifetime `'a`.

In a lending API, the returned type may contain references whose validity depends on the borrowed object. The bound makes the relationship explicit.

The method:

```rust
fn next<'a>(&'a mut self) -> Option<Self::Item<'a>>;
```

then connects the lifetime of the mutable borrow to the lifetime parameter of the associated type.

This is not a mechanism for extending the object's lifetime.

It does not make a reference valid for longer than the object it borrows. Instead, it describes the relationship the compiler must enforce.

### Understanding the relationship

Consider:

```rust
fn next<'a>(&'a mut self) -> Option<Self::Item<'a>>;
```

There are two important parts:

1. `&'a mut self` says that the method exclusively borrows the object for `'a`.
2. `Self::Item<'a>` allows the returned associated type to depend on that same lifetime.

This is what enables a lending API.

When reading GAT-based code, always ask:

- Which object is being borrowed?
- Which lifetime represents that borrow?
- Does the returned type contain a reference?
- How long is that reference allowed to remain valid?

These questions make the purpose of the lifetime parameters much easier to understand.

## 8. GATs and `impl Iterator + '_`

You may encounter APIs that return iterators using `impl Iterator + '_`.

For example:

```rust
fn names(&self) -> impl Iterator<Item = &str> + '_ {
    self.users.iter().map(|user| user.name.as_str())
}
```

This is useful because the returned iterator borrows from `self`.

The `'_` communicates that the returned iterator is limited by the relevant borrow of the object.

However, this is not the same as a lending iterator.

The iterator's `Item` is still a fixed associated type. In this example, it is a shared reference whose lifetime is tied to the underlying borrowed data.

A lending iterator is different because the item returned by each call can depend on the lifetime of that individual call's borrow of the iterator.

| `impl Iterator + '_` | Lending iterator with GAT |
|---|---|
| Returned iterator may borrow from `self` | Returned item may borrow from the iterator |
| Uses the ordinary `Iterator` associated type | Uses a lifetime-parameterized associated type |
| Suitable for many borrowed collections and views | Suitable for results tied to each individual method borrow |
| Does not provide a lending `next()` relationship | Can express lending relationships |

Do not use GATs merely because a method returns something that borrows from `self`. Ordinary iterator and reference-returning APIs already handle many such cases.

Use a GAT when the associated result itself must vary with a generic parameter such as the method's borrow lifetime.

## 9. GATs and trait objects

GATs introduce another API-design consideration: trait objects.

A trait object such as:

```rust
Box<dyn Repository>
```

uses dynamic dispatch. The concrete implementation is hidden behind a trait interface.

However, traits with generic associated types generally cannot be used directly as ordinary trait objects when those generic associated types are part of the trait interface.

The reason is that a trait object needs a usable, erased interface. A GAT introduces an associated type family whose concrete type can vary with generic parameters.

This is a limitation to consider when designing public abstraction boundaries.

If dynamic dispatch is essential, possible alternatives include:

- using an ordinary associated type when the relationship does not need to vary;
- returning owned values;
- using a separate object-safe interface;
- redesigning the boundary so the borrowing operation stays behind a concrete generic abstraction.

The right choice depends on whether the API needs lending semantics, dynamic dispatch, or both.

Do not remove a useful borrowing relationship just to force every abstraction into a trait object. Equally, do not introduce GATs when an ordinary object-safe trait is sufficient.

## 10. Stable Rust support and practical limitations

Generic Associated Types were stabilised in Rust 1.65.

They are part of stable Rust and are suitable for normal library and application development.

However, their existence does not mean every GAT-heavy API is straightforward.

Some practical challenges include:

- more complex lifetime relationships;
- difficult compiler diagnostics;
- associated-type projections that are harder to read;
- constraints when designing trait objects;
- more demanding generic bounds in larger trait hierarchies.

GATs also interact with other advanced type-system features. Complex combinations may require careful API design and familiarity with Rust's trait and lifetime rules.

The best practice remains:

**Prefer ordinary associated types until a genuine need for a generic associated type appears.**

GATs are a capability, not a requirement for every abstraction.

## 11. Common mistakes

### Mistake 1: Assuming GATs are just generic methods

A generic method has parameters that vary for each method call.

A GAT defines an associated type family that can vary according to its own generic parameters.

They are related, but they solve different problems.

### Mistake 2: Using GATs whenever a method returns a reference

Many ordinary methods can return references tied to `&self` without GATs.

GATs are useful when the associated type itself must depend on a lifetime or another generic parameter.

### Mistake 3: Confusing a lending iterator with an ordinary iterator

An ordinary iterator has one fixed `Item` type per implementation.

A lending iterator can return an item whose type depends on the lifetime of the current borrow of the iterator.

That distinction is the reason for the GAT.

### Mistake 4: Ignoring lifetime bounds

A GAT that returns references needs appropriate lifetime relationships.

The bound `where Self: 'a` is not decorative. It expresses an important constraint on the type family.

### Mistake 5: Introducing unnecessary generic complexity

If an ordinary associated type expresses the required relationship, use it.

A more expressive type system is useful only when the additional expressiveness solves an actual design problem.

## 12. Exercises

1. **Lending cursor:** Add a GAT to a cursor that yields borrowed rows. Make the returned row borrow from the cursor's underlying data rather than cloning it.

2. **Lifetime bound:** Explain the purpose of the bound `where Self: 'a` in a GAT declaration. Describe what relationship it establishes and why it matters for a lending API.

3. **GAT versus `impl Iterator + '_`:** Compare a lending iterator with a method returning `impl Iterator + '_`. Explain which one allows each returned item to borrow from the individual method call.

4. **Ownership analysis:** Given a GAT-based repository, identify whether its returned row is owned or borrowed. Explain what determines how long the row can remain valid.

5. **Ordinary associated type comparison:** Design a simple abstraction that can be implemented using an ordinary associated type. Then consider whether a GAT adds any real benefit. Explain your decision.

## Chapter summary

Generic Associated Types allow associated types to depend on generic parameters, including lifetimes.

Their most important practical application is lending APIs, where a method returns a value that borrows from the object being called.

An ordinary associated type represents one fixed type for an implementation. A GAT represents a family of types that can vary according to a lifetime or another generic parameter.

This makes it possible to express borrowing relationships that ordinary associated types cannot represent, such as lending iterators and cursors that return temporary mutable views.

GATs have been stable since Rust 1.65, but they introduce additional complexity in lifetime reasoning, generic bounds, and trait-object design.

**Use a GAT when the relationship between an associated type and a generic parameter is essential to the abstraction. Otherwise, keep the interface simple.**