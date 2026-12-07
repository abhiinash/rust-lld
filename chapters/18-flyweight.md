# Chapter 18

# Flyweight: Sharing Structure Under Memory Pressure

## Learning objectives

- distinguish intrinsic and extrinsic state;
- share immutable structure safely;
- use interning and identity maps when memory matters;
- avoid premature intern pools;
- account for lifetime and synchronization.

## Thousands of map tiles

A map displays millions of tiles. Every tile stores a repeated style name, font, and rendering policy. The actual position and elevation differ per tile, while style data is shared.

```rust
use std::collections::HashMap;
use std::sync::Arc;

#[derive(Clone)]
struct TileStyle { color: String, font: String }

#[derive(Clone)]
struct Tile {
    x: i32,
    y: i32,
    style: Arc<TileStyle>,
}

fn main() {
    let ocean = Arc::new(TileStyle { color: "blue".to_owned(), font: "sans".to_owned() });
    let tiles = vec![Tile { x: 1, y: 2, style: ocean.clone() }, Tile { x: 2, y: 2, style: ocean }];
    assert_eq!(Arc::strong_count(&tiles[0].style), 2);
}
```

The style is intrinsic shared state. Coordinates are extrinsic state owned by the tile or passed to the renderer.

## Intern pool

```rust
use std::collections::HashMap;
use std::sync::{Arc, RwLock, OnceLock};

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct TokenStyle { color: String, weight: u8 }

fn styles() -> &'static RwLock<HashMap<TokenStyle, Arc<TokenStyle>>> {
    static POOL: OnceLock<RwLock<HashMap<TokenStyle, Arc<TokenStyle>>>> = OnceLock::new();
    POOL.get_or_init(|| RwLock::new(HashMap::new()))
}

fn intern(style: TokenStyle) -> Arc<TokenStyle> {
    if let Some(existing) = styles().read().unwrap().get(&style).cloned() { return existing; }
    let mut pool = styles().write().unwrap();
    pool.entry(style).or_insert_with_key(|key| Arc::new(key.clone())).clone()
}

fn main() { let _ = intern(TokenStyle { color: "blue".to_owned(), weight: 1 }); }
```

This pool is only worthwhile if repeated data and memory pressure justify identity and synchronization. `Weak` or bounded eviction may be needed for large, temporary style sets.

## String interning

Use a dedicated crate or standard interning pattern for frequent repeated strings. Do not intern every string; hashing and synchronization may cost more than storage.

## Copy-on-write themes

```rust
use std::sync::Arc;

struct Theme { font: &'static str }
struct Document { theme: Arc<Theme> }

fn main() {
    let theme = Arc::new(Theme { font: "serif" });
    let _a = Document { theme: theme.clone() };
    let _b = Document { theme };
}
```

## Trade-offs

- `Arc` shares immutable data safely.
- Intern pools add synchronization and lifetime management.
- Extrinsic state reduces object size but complicates APIs.
- Identity semantics can accidentally become public protocol.

## Exercises

1. Intern repeated product category names.
2. Measure memory use before and after `Arc` sharing.
3. Explain why position is extrinsic for a tile.
4. Implement bounded style eviction.
5. Choose `Rc`, `Arc`, or owned strings for a single-threaded renderer.

## Chapter summary

Flyweight shares large intrinsic state while keeping per-object state external. Rust uses `Arc`, intern pools, and immutable data structures. Introduce it only when memory profiling proves the repeated data is a real cost.
