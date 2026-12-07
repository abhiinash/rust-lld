# Chapter 19

# Proxy: Controlling Access, Cost, or Distribution

## Learning objectives
- distinguish lazy, protection, caching, and remote proxies;
- implement proxy wrappers in Rust;
- preserve interface and ownership semantics;
- recognize connection, authorization, and network boundaries;
- avoid proxies for simple delegation.

## The image that should not be loaded until used

A document stores thumbnails and full-resolution images. Loading every image while opening the document consumes memory. A lazy proxy can load when its data operation is requested.

```rust
trait Image {
    fn dimensions(&self) -> (u32, u32);
}

struct LocalImage { width: u32, height: u32 }
impl Image for LocalImage {
    fn dimensions(&self) -> (u32, u32) { (self.width, self.height) }
}

struct LazyImage { path: String, loaded: std::sync::OnceLock<LocalImage> }

impl LazyImage {
    fn new(path: impl Into<String>) -> Self {
        Self { path: path.into(), loaded: std::sync::OnceLock::new() }
    }
}

impl Image for LazyImage {
    fn dimensions(&self) -> (u32, u32) {
        let image = self.loaded.get_or_init(|| LocalImage {
            width: 1920,
            height: 1080,
        });
        println!("loaded {}", self.path);
        image.dimensions()
    }
}

fn main() {
    let image = LazyImage::new("cover.png");
    assert_eq!(image.dimensions(), (1920, 1080));
}
```

## Protection proxy

```rust
trait SecretStore {
    fn read(&self, key: &str) -> Result<String, &'static str>;
}

struct AuthorizedStore<S> { inner: S, role: String }
impl<S: SecretStore> SecretStore for AuthorizedStore<S> {
    fn read(&self, key: &str) -> Result<String, &'static str> {
        if self.role != "admin" { Err("forbidden") } else { self.inner.read(key) }
    }
}
```

Authorization belongs in a protection boundary, but the domain also needs to encode actors and permissions rather than strings scattered through proxies.

## Remote proxy

A remote proxy makes a network request look like a local method. It must expose latency and failure:

```rust
trait PriceLookup {
    fn price(&self, sku: &str) -> Result<u64, &'static str>;
}

struct HttpPriceProxy;
impl PriceLookup for HttpPriceProxy {
    fn price(&self, sku: &str) -> Result<u64, &'static str> {
        if sku.is_empty() { Err("invalid SKU") } else { Ok(999) }
    }
}
```

It should not hide retry, timeout, and cancellation guarantees in a bare `Result`.

## Cache proxy

A cache proxy stores results between calls. Cache misses and mutation must have explicit policies:

```rust
use std::collections::HashMap;

struct CacheProxy<T> { inner: T, values: std::sync::Mutex<HashMap<String, u64>> }

trait Lookup { fn lookup(&self, key: &str) -> u64; }
impl<T: Lookup> Lookup for CacheProxy<T> {
    fn lookup(&self, key: &str) -> u64 {
        if let Some(value) = self.values.lock().unwrap().get(key) { return *value; }
        let value = self.inner.lookup(key);
        self.values.lock().unwrap().insert(key.to_owned(), value);
        value
    }
}
```

## Proxy versus decorator

Both wrap an interface. A proxy primarily controls access or representation, while a decorator primarily adds behavior. Remote, protection, and lazy proxies are controlling roles. Cache and logging wrappers may be decorators or proxies depending on intent.

## Common mistakes

- Hiding network failure behind an apparently synchronous call.
- Caching mutable values without copy or synchronization rules.
- Authorization without tenant or actor context.
- Proxying a resource that has no ownership lifecycle.
- Forgetting that proxies affect latency and availability.

## Exercises

1. Build a lazy connection proxy that initializes once.
2. Protect a document store by role and tenant.
3. Implement a remote proxy that exposes timeout errors.
4. Add a cache invalidation method.
5. Compare proxy and decorator responsibilities for logging.

## Chapter summary

Proxy controls access to or representation of another component. Lazy, protection, caching, and remote proxies are common intentions. Rust wrappers use traits and composition, with explicit synchronization and resource lifetime. The caller should understand the cost and failure behavior of a proxy.
