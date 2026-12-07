

# Chapter 18

# Flyweight: Sharing Structure Under Memory Pressure

## Learning objectives

By the end of this chapter, you should be able to:

- distinguish intrinsic state from extrinsic state;
- recognise when many objects contain duplicated data;
- share immutable structures safely using Rust ownership types;
- implement a basic intern pool;
- understand string interning and identity-based reuse;
- use shared ownership and copy-on-write appropriately;
- reason about synchronization, lifetimes, and memory retention;
- determine whether Flyweight is worthwhile through measurement rather than assumption.

## 1. The problem: thousands of objects, repeated data

Imagine a map-rendering application displaying millions of tiles.

Each tile has its own:

- horizontal coordinate;
- vertical coordinate;
- elevation;
- visibility state.

But every tile also stores information about its visual appearance:

- colour;
- font;
- rendering policy;
- texture information;
- style configuration.

Suppose a map contains 500,000 ocean tiles. If every tile owns a separate copy of the same ocean style, the application stores the same information hundreds of thousands of times.

The data might look like this:

```text
Tile 1                         Tile 2
+----------------------+       +----------------------+
| x: 10                |       | x: 11                |
| y: 20                |       | y: 20                |
| colour: blue         |       | colour: blue         |
| font: sans           |       | font: sans           |
| rendering: smooth    |       | rendering: smooth    |
+----------------------+       +----------------------+

Tile 3                         Tile 4
+----------------------+       +----------------------+
| x: 12                |       | x: 13                |
| y: 20                |       | y: 20                |
| colour: blue         |       | colour: blue         |
| font: sans           |       | font: sans           |
| rendering: smooth    |       | rendering: smooth    |
+----------------------+       +----------------------+
```

The coordinates differ, but the style is identical.

Why store the same style repeatedly?

We can separate the data into two categories:

1. Data that belongs to an individual tile.
2. Data that can be shared by every tile using the same style.

This is the central idea behind the Flyweight pattern.

## 2. Understanding Flyweight

Flyweight reduces memory consumption by sharing repeated, reusable state between many objects.

Instead of storing every piece of information inside every object, we divide the state into:

- **Intrinsic state:** relatively stable information that can be shared between multiple objects.
- **Extrinsic state:** information that varies between objects and must be supplied or stored separately.

For the map example:

| State | Classification | Reason |
|---|---|---|
| Tile colour | Intrinsic | Shared by tiles using the same style |
| Font | Intrinsic | Shared rendering configuration |
| Rendering policy | Intrinsic | Reusable style information |
| X coordinate | Extrinsic | Different for each tile |
| Y coordinate | Extrinsic | Different for each tile |
| Elevation | Extrinsic | Depends on the individual tile |

The important distinction is not whether a value is technically immutable or mutable. It is whether that value is part of a reusable shared representation or belongs to an individual instance.

Intrinsic state is generally immutable while shared. Extrinsic state remains specific to the object or operation.

### 2.1 The conceptual structure

```text
                    Flyweight
                 Shared Style Data
                 +--------------+
                 | colour       |
                 | font         |
                 | rendering    |
                 +--------------+
                       ^
             __________|__________
            |          |          |
            |          |          |
         Tile 1     Tile 2     Tile 3
         +------+   +------+   +------+
         | x: 1 |   | x: 2 |   | x: 3 |
         | y: 4 |   | y: 4 |   | y: 4 |
         +------+   +------+   +------+
```

Each tile retains its own coordinates but refers to shared style information.

The number of tile objects can grow without requiring a separate copy of the style for each one.

## 3. Sharing immutable state with `Arc`

Rust provides several ownership tools for sharing data.

For single-threaded shared ownership, `Rc<T>` is commonly used.

For thread-safe shared ownership, `Arc<T>` is appropriate.

Consider the original map-tile example:

```rust
use std::sync::Arc;

#[derive(Clone)]
struct TileStyle {
    color: String,
    font: String,
}

#[derive(Clone)]
struct Tile {
    x: i32,
    y: i32,
    style: Arc<TileStyle>,
}

fn main() {
    let ocean = Arc::new(TileStyle {
        color: "blue".to_owned(),
        font: "sans".to_owned(),
    });

    let tiles = vec![
        Tile {
            x: 1,
            y: 2,
            style: ocean.clone(),
        },
        Tile {
            x: 2,
            y: 2,
            style: ocean,
        },
    ];

    assert_eq!(Arc::strong_count(&tiles[0].style), 2);
}
```

Both tiles refer to the same allocation.

The `Arc::clone()` operation does not clone the underlying `TileStyle`. It creates another shared owner and increments the reference count.

Conceptually:

```text
Tile 1.style ---------+
                      |
                      v
                +-----------+
                | TileStyle |
                | colour    |
                | font      |
                +-----------+
                      ^
                      |
Tile 2.style ---------+
```

The style is allocated once, while both tiles own a reference to it.

### 3.1 Why `Arc`?

`Arc` stands for *Atomically Reference Counted*.

It maintains a reference count so that the shared allocation can remain alive while owners still exist.

When an `Arc` is cloned:

- another strong owner is created;
- the reference count increases;
- the underlying value is not duplicated.

When a strong owner is dropped, the count decreases. Once the last strong owner disappears, the allocation can be destroyed, provided no other ownership mechanism keeps it alive.

`Arc` is useful when:

- multiple objects need the same data;
- those objects may live independently;
- shared ownership is required across threads;
- the shared value can remain immutable.

### 3.2 `Arc` does not make its contents mutable

A common misunderstanding is that `Arc<T>` makes a value thread-safe and mutable.

It does not.

`Arc` provides thread-safe reference counting. It does not automatically provide safe shared mutation of the inner value.

For shared immutable state, this is usually exactly what we want.

If mutation is required, additional synchronization or a different ownership design is needed.

For example:

```rust
use std::sync::{Arc, RwLock};

struct SharedConfiguration {
    theme: Arc<RwLock<String>>,
}
```

This permits shared mutation through a lock, but it introduces synchronization and runtime failure considerations.

Flyweight designs generally benefit from keeping intrinsic state immutable. That allows many consumers to share it without coordinating modifications.

## 4. Moving extrinsic state outside the shared object

The previous example stores coordinates inside each tile. This is important because coordinates are not part of the reusable style.

We can make the separation more explicit:

```rust
use std::sync::Arc;

struct TileStyle {
    color: String,
    font: String,
}

struct Tile {
    position: (i32, i32),
    elevation: i16,
    style: Arc<TileStyle>,
}

fn render_tile(tile: &Tile) {
    println!(
        "Rendering tile at {:?}, elevation {}, colour {}",
        tile.position,
        tile.elevation,
        tile.style.color
    );
}
```

The style contains reusable information. The tile contains information that varies per tile.

This separation also changes how APIs are designed.

A rendering operation may receive the shared style and the extrinsic information separately:

```rust
fn render(
    style: &TileStyle,
    position: (i32, i32),
    elevation: i16,
) {
    println!(
        "Drawing at {:?}, elevation {}, colour {}",
        position,
        elevation,
        style.color
    );
}
```

The shared data does not need to know where it is being used.

### 4.1 Why not share everything?

Not all repeated-looking data should automatically become shared state.

For example, suppose every tile has a `visible` flag. Many tiles might happen to be visible, but visibility is still an individual property.

If we put visibility inside a shared style, changing the visibility of one tile could affect every tile using that style.

The separation must follow the meaning of the data, not merely whether its current values happen to be equal.

A useful design question is:

**Does this value describe the reusable representation, or does it describe this particular instance?**

That question helps determine whether state belongs in a Flyweight or in the individual object.

## 5. Intern pools: sharing equal values

The previous example manually created one style and shared it between tiles.

But what happens when styles are created dynamically?

Suppose a renderer receives style descriptions from thousands of documents. It might encounter the same style repeatedly:

```text
blue + sans + weight 1
blue + sans + weight 1
red  + serif + weight 2
blue + sans + weight 1
red  + serif + weight 2
```

We want equal styles to reuse the same allocation.

An **intern pool** stores canonical instances of values. When a new value arrives, the pool checks whether an equivalent value already exists.

If it does, the existing shared instance is returned. Otherwise, the new value is inserted.

### 5.1 Implementing a simple intern pool

Rust's `HashMap` can provide the lookup mechanism.

```rust
use std::collections::HashMap;
use std::sync::{Arc, OnceLock, RwLock};

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct TokenStyle {
    color: String,
    weight: u8,
}

fn styles() -> &'static RwLock<HashMap<TokenStyle, Arc<TokenStyle>>> {
    static POOL: OnceLock<
        RwLock<HashMap<TokenStyle, Arc<TokenStyle>>>
    > = OnceLock::new();

    POOL.get_or_init(|| RwLock::new(HashMap::new()))
}

fn intern(style: TokenStyle) -> Arc<TokenStyle> {
    if let Some(existing) = styles()
        .read()
        .unwrap()
        .get(&style)
        .cloned()
    {
        return existing;
    }

    let mut pool = styles().write().unwrap();

    pool.entry(style)
        .or_insert_with_key(|key| Arc::new(key.clone()))
        .clone()
}
```

Let's understand the important parts.

**The key type**

```rust
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct TokenStyle {
    color: String,
    weight: u8,
}
```

The style derives `Hash`, `Eq`, and `PartialEq` because the map needs to compare and hash values.

Two styles are considered equal when their fields are equal.

**The pool**

```rust
static POOL: OnceLock<
    RwLock<HashMap<TokenStyle, Arc<TokenStyle>>>
> = OnceLock::new();
```

The pool is initialized once and then reused.

`RwLock` permits multiple concurrent readers or one writer at a time.

**The lookup**

```rust
if let Some(existing) = styles()
    .read()
    .unwrap()
    .get(&style)
    .cloned()
{
    return existing;
}
```

The function first checks whether the style already exists.

If it does, the existing `Arc` is cloned and returned. The underlying style allocation remains shared.

**The insertion**

```rust
pool.entry(style)
    .or_insert_with_key(|key| Arc::new(key.clone()))
    .clone()
```

If the style is absent, the pool inserts a new shared allocation.

The returned `Arc` is another owner of that allocation.

### 5.2 Why check twice?

The function performs a read lookup and then a write lookup.

This is intentional.

Imagine two threads trying to intern the same style:

1. Thread A checks the pool and finds nothing.
2. Thread B checks the pool and also finds nothing.
3. Thread A obtains the write lock and inserts the style.
4. Thread B obtains the write lock afterward.

Thread B must not blindly insert another allocation. The `entry()` operation checks again while holding the write lock.

This avoids creating duplicate canonical entries due to concurrent requests.

### 5.3 The cost of a global pool

A global intern pool is not automatically a good design.

It introduces several concerns:

- synchronization between threads;
- hashing and equality comparisons;
- lock contention;
- allocation and cloning costs;
- memory retained by the pool;
- possible lock poisoning;
- lifecycle and eviction policies.

In the example, the map owns strong `Arc` references to every inserted style. Even if no tile uses a style anymore, the pool can keep that allocation alive.

This can become a memory leak in practical terms: the memory remains reachable and cannot be reclaimed, even though the application no longer needs the entry.

The pool therefore needs a lifecycle strategy.

Possible approaches include:

- bounded capacity;
- explicit removal;
- scoped pools;
- weak references;
- periodic cleanup;
- avoiding a global pool entirely.

The right choice depends on how frequently values are reused and how long they need to remain available.

### 5.4 Lock poisoning

The example uses `.unwrap()` when acquiring locks.

This is acceptable for a short illustrative example, but production code should consider what happens if another thread panics while holding the lock.

A poisoned lock reports that its protected state may have been left inconsistent.

The application may choose to recover the inner value, return an error, or treat the situation as fatal. That decision should be deliberate.

## 6. Weak references and intern-pool lifetime

A strong `Arc` keeps an allocation alive.

Sometimes a pool should be able to locate an existing value without keeping it alive forever.

This is where `Weak<T>` becomes useful.

A weak reference does not count as a strong owner. It can refer to an allocation while that allocation exists, but it does not prevent the allocation from being destroyed.

Consider:

```rust
use std::sync::{Arc, Weak};

struct Theme {
    font: String,
}

fn main() {
    let theme = Arc::new(Theme {
        font: "serif".to_owned(),
    });

    let weak: Weak<Theme> = Arc::downgrade(&theme);

    assert!(weak.upgrade().is_some());

    drop(theme);

    assert!(weak.upgrade().is_none());
}
```

`Arc::downgrade()` creates a weak reference.

`upgrade()` attempts to obtain a strong `Arc`. It returns `None` if the allocation has already been destroyed.

An intern pool can use weak references to avoid permanently owning every value it has ever interned.

Conceptually:

```text
Intern pool
    |
    v
Weak references
    |
    +------> Style A allocation
    |
    +------> Style B allocation
    |
    +------> Style C allocation

Tiles or other consumers
    |
    +------> Strong Arc ownership
```

If no consumer owns Style B anymore, its allocation can disappear. The pool's weak reference will no longer upgrade.

### 6.1 Weak references do not automatically remove map entries

There is an important distinction:

- `Weak` allows the underlying allocation to be destroyed.
- The map entry containing the `Weak` value may still remain.

A pool using weak references should periodically remove entries whose weak references can no longer be upgraded.

This is a cleanup policy, not an automatic side effect of using `Weak`.

Weak references are useful when the pool should behave as a cache of reusable allocations rather than a permanent owner of every value.

## 7. String interning

String interning is a specialised application of Flyweight.

Applications often process repeated strings:

- programming-language identifiers;
- configuration keys;
- protocol field names;
- database column names;
- product categories;
- markup element names;
- compiler symbols.

Imagine parsing a large source file containing the identifier `customer_id` thousands of times.

If every occurrence owns an independent `String`, the same character sequence may be stored repeatedly.

Interning can represent equal strings through shared allocations or compact identifiers.

### 7.1 Shared strings with `Arc<str>`

One simple representation is:

```rust
use std::sync::Arc;

#[derive(Clone)]
struct Symbol {
    name: Arc<str>,
}

fn main() {
    let name: Arc<str> = Arc::from("customer_id");

    let first = Symbol {
        name: name.clone(),
    };

    let second = Symbol {
        name,
    };

    assert_eq!(first.name, second.name);
}
```

The two symbols share the same string allocation.

`Arc<str>` is useful when the string is immutable and shared ownership is required.

It does not itself perform interning. It only provides shared ownership. A separate lookup structure is needed to guarantee that equal incoming strings reuse the same allocation.

### 7.2 Interning versus copying

Interning is most useful when:

- strings repeat frequently;
- strings are relatively large or numerous;
- the pool can be reused across many operations;
- the cost of lookup is lower than the cost of repeated allocation and storage.

It may be a poor choice when:

- strings are mostly unique;
- the strings are short;
- the pool retains data longer than necessary;
- synchronization costs are significant;
- the application rarely compares or reuses the values.

Hashing and synchronization are not free.

Do not intern every string merely because a string interning library exists.

### 7.3 Symbol IDs

Another approach is to assign compact identifiers to interned strings.

Conceptually:

```rust
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
struct SymbolId(u32);
```

Instead of storing the full string in every object, an object can store a small identifier.

The interner maintains a mapping between strings and IDs.

```text
"customer_id"  ----> SymbolId(1)
"product_name" ----> SymbolId(2)
"created_at"   ----> SymbolId(3)
```

This can make comparisons and storage more efficient.

However, the application now needs access to the symbol table when it needs the original string.

The ID is meaningful only within the identity and lifetime rules of the relevant interning context.

This is especially important in compilers and interpreters, where symbol tables often belong to a compilation session or module.

## 8. Copy-on-write themes

Flyweight works best when shared data remains immutable.

But sometimes an application needs a mostly shared object that can be customised for a particular consumer.

For example, several documents may use the same theme. One document may later need a slightly different font.

Copy-on-write is useful here.

Instead of copying the shared value immediately, the application shares it until a mutation is requested. At that point, a private copy is created if the value is shared.

Rust provides `Arc::make_mut()` for this purpose.

```rust
use std::sync::Arc;

#[derive(Clone)]
struct Theme {
    font: String,
    background: String,
}

struct Document {
    theme: Arc<Theme>,
}

fn main() {
    let shared_theme = Arc::new(Theme {
        font: "serif".to_owned(),
        background: "white".to_owned(),
    });

    let mut first = Document {
        theme: shared_theme.clone(),
    };

    let second = Document {
        theme: shared_theme,
    };

    Arc::make_mut(&mut first.theme).font = "sans".to_owned();

    assert_eq!(first.theme.font, "sans");
    assert_eq!(second.theme.font, "serif");
}
```

Before mutation, both documents share the same theme allocation.

When `Arc::make_mut()` is called:

- if the value is uniquely owned, it can be mutated directly;
- if other strong owners exist, the value is cloned and the caller receives a separate allocation.

The second document continues using the original theme.

### 8.1 Why is `Clone` required?

`Arc::make_mut()` needs to be able to duplicate the inner value if it is shared.

That is why `Theme` derives `Clone`.

The operation does not silently mutate data seen by every owner. It preserves the isolation expected from copy-on-write.

### 8.2 Copy-on-write is not always cheaper

Copy-on-write delays cloning. It does not eliminate cloning.

If nearly every consumer modifies its own copy, the application may eventually perform as many allocations as an ordinary owned design.

It is especially useful when:

- most consumers only read the shared value;
- mutations are relatively rare;
- cloning is cheaper than maintaining complicated shared mutable state;
- independent customisation is needed.

## 9. Choosing between `Rc`, `Arc`, and owned values

Flyweight often involves choosing an ownership strategy.

Rust provides several possibilities.

| Type | Ownership model | Typical use |
|---|---|---|
| `T` | Owned value | Independent data owned by one object |
| `&T` | Borrowed reference | Temporary access without transferring ownership |
| `Rc<T>` | Shared, single-threaded ownership | Shared immutable data in one thread |
| `Arc<T>` | Shared, thread-safe ownership | Shared immutable data across threads |
| `Weak<T>` | Non-owning reference to shared allocation | Avoiding strong ownership cycles or permanent pool ownership |
| `Arc<Mutex<T>>` | Shared mutable access with locking | Coordinated mutation across threads |
| `Arc<RwLock<T>>` | Shared mutable access with reader/writer locking | Read-heavy shared mutable state |

### 9.1 `Rc` for single-threaded applications

A GUI application or a single-threaded renderer might use `Rc<T>` instead of `Arc<T>`.

`Rc` does not use atomic reference counting, so it generally has lower overhead in single-threaded contexts.

It cannot be transferred freely between threads because its reference counting is not thread-safe.

### 9.2 `Arc` for multithreaded applications

A multithreaded renderer may distribute tiles across worker threads.

If several workers need access to the same immutable style, `Arc<T>` is a suitable choice.

The atomic reference count allows ownership to be safely shared across threads when the inner type satisfies the required thread-safety constraints.

### 9.3 Owned values for simple cases

Do not automatically introduce shared ownership.

If each object contains only a small value, such as a two-byte identifier, storing it directly may be simpler and cheaper than allocating a separate shared object.

For example:

```rust
struct Tile {
    x: i32,
    y: i32,
    style_id: u16,
}
```

A compact identifier can be more efficient than an `Arc` when a separate style table already exists.

The choice depends on the representation, access pattern, and actual memory cost.

## 10. Measuring whether Flyweight is worthwhile

Flyweight is a memory optimisation pattern.

That means it should solve a demonstrated memory problem.

Consider two possible representations.

**Owned style per tile**

```rust
struct Tile {
    x: i32,
    y: i32,
    style: TileStyle,
}
```

**Shared style**

```rust
use std::sync::Arc;

struct Tile {
    x: i32,
    y: i32,
    style: Arc<TileStyle>,
}
```

The shared representation reduces duplicated style storage, but introduces:

- an additional allocation for each distinct style;
- reference-counting overhead;
- pointer indirection;
- potentially more complicated lifecycle management.

If the style is tiny and rarely repeated, the shared representation may consume more memory or perform worse.

### 10.1 Think about the actual memory model

Suppose:

- there are \(N\) objects;
- each object stores an intrinsic structure of size \(S\);
- there are \(K\) unique intrinsic structures;
- each object has extrinsic state of size \(E\).

A simplified owned representation uses approximately:

\[
M_{\text{owned}} = N(S + E)
\]

A simplified shared representation uses approximately:

\[
M_{\text{shared}} = KS + NE
\]

The potential savings are:

\[
\Delta M = (N-K)S
\]

This model ignores allocation metadata, pointer storage, alignment, allocator overhead, and reference-counting costs.

It nevertheless shows why Flyweight is most attractive when:

- \(N\) is large;
- \(K\) is much smaller than \(N\);
- \(S\) is significant.

If almost every object has a unique style, then \(K\) approaches \(N\), and the benefit becomes small.

### 10.2 Measure allocation and runtime costs

Useful measurements include:

- total heap allocation;
- peak resident memory;
- number of unique shared values;
- allocation frequency;
- time spent hashing and looking up values;
- lock contention;
- rendering or processing time.

Benchmark the original design and the shared design under realistic workloads.

For Rust projects, tools such as Criterion can help measure performance. Memory profiling tools can help inspect allocation behaviour and peak memory use.

Do not optimise solely from the apparent size of a struct. Heap allocations, allocator metadata, cache locality, and access patterns can change the actual result.

## 11. Flyweight and object identity

Interning introduces another subtle design question: identity.

Suppose two styles have identical fields.

Are they simply equal values, or must they be the exact same allocation?

These are different concepts.

**Value equality** means the values contain equivalent data.

**Pointer identity** means two references point to the same allocation.

Interning often makes equal values share one allocation, but application correctness should not accidentally depend on pointer identity unless that is an intentional part of the design.

For example, this is a value-based comparison:

```rust
if first_style.as_ref() == second_style.as_ref() {
    println!("Equivalent styles");
}
```

Pointer identity can be checked with `Arc::ptr_eq()`:

```rust
if Arc::ptr_eq(&first_style, &second_style) {
    println!("Same allocation");
}
```

The two comparisons answer different questions.

This matters when designing caches, symbol tables, compiler representations, and serialisation formats.

A pointer address should not become a persistent identifier or external protocol value. Allocation addresses are implementation details and may change between executions.

## 12. Where Flyweight is useful

Flyweight is particularly useful in systems that represent many objects with repeated immutable structure.

Examples include:

| System | Potential shared state | Extrinsic state |
|---|---|---|
| Map renderer | Tile styles, textures | Position, elevation |
| Text editor | Font and syntax styles | Character ranges, cursor positions |
| Compiler | Interned identifiers | Source locations |
| Game engine | Meshes, materials | Entity position, health |
| Document renderer | Themes and formatting rules | Page number, element position |
| Network protocol parser | Field-name strings | Packet offsets |
| UI framework | Immutable style definitions | Widget state and layout |

The pattern is particularly interesting in compilers.

A compiler may encounter the same identifier thousands of times. Interning allows those occurrences to refer to one canonical symbol representation rather than repeatedly storing equivalent strings.

Similarly, a game engine may have thousands of entities using the same mesh or material while retaining separate transforms and runtime state.

## 13. Common mistakes

### 1. Sharing mutable state without a policy

If several objects share the same mutable style, changing one object may unexpectedly affect all others.

Prefer immutable shared state unless coordinated mutation is genuinely required.

### 2. Using `Arc` for everything

`Arc` has allocation, pointer-indirection, and atomic reference-counting costs.

A small copied value may be cheaper and simpler.

### 3. Creating an unbounded global intern pool

A global pool holding strong references can retain every inserted value indefinitely.

Use an appropriate lifecycle strategy.

### 4. Interning unique values

Interning has a cost. If most values are unique, the lookup and allocation overhead may outweigh the savings.

### 5. Confusing value equality with pointer identity

Two values can be equivalent without sharing an allocation.

Do not make application correctness depend on pointer identity accidentally.

### 6. Moving extrinsic state into the shared representation

Coordinates, cursor positions, and individual object state should not be placed in a shared Flyweight merely because they are stored alongside style information in the original design.

### 7. Ignoring synchronization

A global intern pool accessed from several threads needs a concurrency strategy.

Locks introduce contention and poisoning considerations.

### 8. Forgetting that `Weak` entries need cleanup

Weak references can allow allocations to disappear, but dead entries may remain in the map until explicitly removed.

### 9. Optimising without measurement

A Flyweight design can make a system more complicated while providing negligible memory savings.

Measure first.

## 14. Exercises

1. Implement a map renderer where every tile owns its own style. Then refactor it so that identical styles are shared using `Arc`.

2. Explain why a tile's coordinates are extrinsic state while its colour and rendering policy may be intrinsic state.

3. Implement an intern pool for repeated product category names.

4. Measure memory use before and after sharing repeated style data. Record the number of unique styles and total objects.

5. Implement bounded style eviction. Explain what happens when a style is removed while existing objects still use it.

6. Choose between `Rc`, `Arc`, and owned strings for a single-threaded renderer. Explain your decision.

7. Implement copy-on-write themes using `Arc::make_mut()`. Verify that modifying one document's theme does not affect another document.

8. Explain why a weak-reference pool may still need to remove dead entries from its `HashMap`.

9. Compare string interning with storing a compact `SymbolId`. Discuss the lookup and lifetime requirements of each design.

10. Design a compiler symbol table that interns identifiers while keeping source positions separate.

## Chapter summary

Flyweight reduces memory usage by sharing repeated intrinsic state between many objects while keeping extrinsic state specific to each object or operation.

The map-tile example demonstrates the distinction: rendering styles can be shared, while coordinates and elevation belong to individual tiles.

Rust supports Flyweight through ownership mechanisms such as `Rc`, `Arc`, and `Weak`. Intern pools can reuse equal values, string interning can reduce repeated string storage, and copy-on-write can preserve shared data until individual customisation is necessary.

However, sharing introduces its own costs: reference counting, pointer indirection, hashing, synchronization, and lifecycle management. A global pool can retain unused values, and pointer identity should not accidentally become part of an external protocol.

The central lesson is that sharing is an optimisation with ownership consequences. Use Flyweight when repeated intrinsic data is substantial, reuse is high, and measurement demonstrates a real benefit.

## Further reading

- [The Rust Book — Shared-State Concurrency](https://doc.rust-lang.org/book/ch16-03-shared-state.html)
- [Rust standard library — `Arc`](https://doc.rust-lang.org/std/sync/struct.Arc.html)
- [Rust standard library — `Rc`](https://doc.rust-lang.org/std/rc/struct.Rc.html)
- [Rust standard library — `Weak`](https://doc.rust-lang.org/std/sync/struct.Weak.html)
- [Rust standard library — `OnceLock`](https://doc.rust-lang.org/std/sync/struct.OnceLock.html)
- [Rust standard library — `HashMap`](https://doc.rust-lang.org/std/collections/struct.HashMap.html)
- *Design Patterns: Elements of Reusable Object-Oriented Software* — Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides.

