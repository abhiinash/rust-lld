# Chapter 16

# Decorator: Adding Behavior Around a Core

## Learning objectives

- wrap behavior without changing a component interface;
- compose decorators dynamically or generically;
- preserve ownership and error semantics;
- distinguish decorators from middleware and proxies;
- use wrappers only for independent optional behavior.

## The data source that needs optional caching

A storage service reads records. Later requirements add compression, caching, metrics, and tracing. Replacing `FileStorage` with a hierarchy of combinations would be expensive.

```rust
trait RecordSource {
    fn read(&self, key: &str) -> Option<String>;
}

struct FileSource;
impl RecordSource for FileSource {
    fn read(&self, key: &str) -> Option<String> { key.strip_prefix("file:").map(str::to_owned) }
}

struct CachingSource<T> { inner: T }

impl<T: RecordSource> RecordSource for CachingSource<T> {
    fn read(&self, key: &str) -> Option<String> {
        println!("cache check: {key}");
        self.inner.read(key)
    }
}

fn main() {
    let source = CachingSource { inner: FileSource }; 
    assert_eq!(source.read("file:config"), Some("config".to_owned()));
}
```

The decorator implements the same interface and forwards or transforms behavior. It can be nested with metrics or tracing wrappers.

## Dynamic decorators

```rust
struct LoggedSource { inner: Box<dyn RecordSource> }
impl RecordSource for LoggedSource {
    fn read(&self, key: &str) -> Option<String> {
        let result = self.inner.read(key);
        println!("read {key}: {}", result.is_some());
        result
    }
}
```

Trait objects permit runtime construction of arbitrary wrapper chains. Generic wrappers avoid allocation and retain concrete types, at the cost of type names such as `A<B<C>>`.

## Error semantics

A decorator must not silently change `Ok`, `Err`, or resource lifecycle:

```rust
trait Loader {
    fn load(&self, path: &str) -> Result<String, &'static str>;
}

struct RetryLoader<L> { inner: L }
impl<L: Loader> Loader for RetryLoader<L> {
    fn load(&self, path: &str) -> Result<String, &'static str> {
        self.inner.load(path).or_else(|_| self.inner.load(path))
    }
}
```

Retry behavior belongs in a decorator only if the core operation is safe to retry.

## Decorator versus proxy

A decorator adds behavior while preserving a role. A proxy controls access to an implementation: lazy loading, authorization, or remote transport. The distinction is intent, and implementations often look similar.

## Common mistakes

- Decorators that return a different meaning than the core operation.
- Mutable wrappers that copy state unexpectedly.
- Retry decorators around non-idempotent writes.
- Deep wrapper nesting with no debugging information.
- Using decorators to hide fundamental feature differences.

## Exercises

1. Add metrics, logging, and caching decorators.
2. Compare generic and trait-object wrappers.
3. Implement a retry decorator only for retryable errors.
4. Explain when middleware is a better name.
5. Test that a decorator preserves `None` and `Err` outcomes.

## Chapter summary

Decorator adds optional behavior around an interface without modifying the core. Rust generic wrappers and trait-object wrappers both support composition. The chain should be understandable and preserve the wrapped component's domain semantics.
