# Chapter 14

# Bridge: Separating Abstraction from Implementation

## Learning objectives

By the end of this chapter, you should be able to:

- Explain why two independent dimensions of variation can create an unnecessarily large type hierarchy.
- Understand the distinction between abstraction and implementation in the Bridge pattern.
- Implement Bridge using Rust traits, generics, and composition.
- Compare static and dynamic dispatch when connecting abstractions to implementations.
- Choose ownership and lifetime boundaries for the implementation.
- Recognize when Bridge is useful and when a simpler design is preferable.
- Distinguish Bridge from Adapter, Strategy, and ordinary composition.

## 1. The problem: remote controls and devices

Imagine developing a device-management library.

The library supports multiple electronic devices:

- Televisions.
- Radios.
- Projectors.
- Speakers.

Users interact with these devices through remote controls.

Initially, the application provides two types of remote:

- Basic remote.
- Advanced remote.

The basic remote supports power and volume controls. The advanced remote provides additional functionality, such as muting or changing channels.

A straightforward design might create separate types for every combination:

```text
Basic TV Remote
Advanced TV Remote

Basic Radio Remote
Advanced Radio Remote

Basic Projector Remote
Advanced Projector Remote
```

This appears manageable with two remote types and two devices.

But imagine the system grows.

There are now:

- Five device types.
- Four remote-control variants.
- Three connection mechanisms.
- Two operating environments.

The number of combinations can grow rapidly.

If every combination requires its own implementation, the system becomes difficult to maintain.

Adding a new device may require changes across every remote variant. Adding a new remote feature may require changes across every device combination.

The underlying problem is that two different dimensions of variation have been placed into one hierarchy.

We need to separate them.

That is the purpose of the **Bridge pattern**.

## 2. What is the Bridge pattern?

Bridge is a structural design pattern that separates an abstraction from its implementation so both can vary independently.

Instead of creating one type for every combination, we create two separate hierarchies:

1. An abstraction hierarchy representing the high-level interface and its variations.
2. An implementation hierarchy representing the underlying operations and their variations.

The abstraction holds a reference to an implementation and delegates the appropriate operations to it.

Conceptually:

```text
             Abstraction
                  |
                  v
            Implementor
                  |
          -----------------
          |       |       |
        Device  Device  Device
          A       B       C
```

The abstraction does not need to know the concrete implementation type.

It only needs to know the operations that implementation provides.

In our example:

- Remote controls belong to the abstraction side.
- Devices belong to the implementation side.
- A remote holds a device implementation.
- Each remote can work with different device types.

This allows the two sides to evolve separately.

### Why is it called Bridge?

The abstraction and implementation are separate structures.

The abstraction communicates with the implementation through a defined interface.

The implementation does not need to inherit from the abstraction or know which abstraction is using it.

The connection between them acts as a bridge.

The pattern is especially useful when both sides are expected to grow independently.

## 3. Understanding the two dimensions

Before implementing Bridge, it is important to understand what is actually being separated.

### Abstraction

The abstraction represents the high-level interface that the application exposes.

In our remote-control example, it represents the operations a user can perform through a remote.

A basic remote might provide:

- Toggle power.
- Increase volume.
- Decrease volume.

An advanced remote might provide additional operations:

- Mute.
- Restore volume.
- Access additional device controls.

These operations describe how the application interacts with a device.

They do not describe how a television or radio internally performs them.

### Implementation

The implementation represents the underlying mechanism that performs the operations.

A television and radio may both support power and volume operations, but their internal behaviour can differ.

The remote does not need to understand those differences.

It only needs a common implementation interface.

This separation is important because the two dimensions have different reasons to change.

| Abstraction changes | Implementation changes |
|---|---|
| New remote variants | New device types |
| New high-level operations | Different hardware behaviour |
| Different user-facing controls | Different platform-specific mechanisms |
| Additional remote policies | Different low-level communication mechanisms |

If these responsibilities are combined, a change on one side can spread into the other.

Bridge creates a boundary between them.

## 4. Implementing Bridge using traits and composition

Rust does not require inheritance to implement Bridge.

Traits define the implementation contract, while structs represent the abstraction and its concrete variations.

Start with the implementation interface:

```rust
trait Device {
    fn power(&mut self);
    fn volume_up(&mut self);
    fn volume_down(&mut self);
}
```

This trait defines what a device must support.

Now implement it for a television:

```rust
struct Tv {
    on: bool,
    volume: u32,
}

impl Device for Tv {
    fn power(&mut self) {
        self.on = !self.on;
    }

    fn volume_up(&mut self) {
        self.volume = self.volume.saturating_add(1);
    }

    fn volume_down(&mut self) {
        self.volume = self.volume.saturating_sub(1);
    }
}
```

A radio can implement the same interface:

```rust
struct Radio {
    on: bool,
    volume: u32,
}

impl Device for Radio {
    fn power(&mut self) {
        self.on = !self.on;
    }

    fn volume_up(&mut self) {
        self.volume = self.volume.saturating_add(1);
    }

    fn volume_down(&mut self) {
        self.volume = self.volume.saturating_sub(1);
    }
}
```

The implementations have different concrete types but expose the same operations.

Now define the abstraction:

```rust
struct BasicRemote<D: Device> {
    device: D,
}

impl<D: Device> BasicRemote<D> {
    fn new(device: D) -> Self {
        Self { device }
    }

    fn toggle_power(&mut self) {
        self.device.power();
    }

    fn volume_up(&mut self) {
        self.device.volume_up();
    }

    fn volume_down(&mut self) {
        self.device.volume_down();
    }
}
```

The remote is generic over any type implementing `Device`.

We can use the same remote with a television or radio:

```rust
fn main() {
    let tv = Tv {
        on: false,
        volume: 20,
    };

    let radio = Radio {
        on: false,
        volume: 10,
    };

    let mut tv_remote = BasicRemote::new(tv);
    let mut radio_remote = BasicRemote::new(radio);

    tv_remote.toggle_power();
    tv_remote.volume_up();

    radio_remote.toggle_power();
    radio_remote.volume_down();
}
```

Notice what we did not create:

- `BasicTvRemote`.
- `BasicRadioRemote`.
- `AdvancedTvRemote`.
- `AdvancedRadioRemote`.

The abstraction and implementation are independent structures.

A new device can implement `Device` and immediately become usable by the existing remote abstraction.

A new remote variant can use the same implementation interface.

This is the central benefit of Bridge.

## 5. Extending the abstraction independently

Suppose the application introduces an advanced remote.

It supports everything the basic remote supports, but also provides a mute operation.

We can extend the abstraction without changing the device implementations.

```rust
struct AdvancedRemote<D: Device> {
    device: D,
}

impl<D: Device> AdvancedRemote<D> {
    fn new(device: D) -> Self {
        Self { device }
    }

    fn toggle_power(&mut self) {
        self.device.power();
    }

    fn volume_up(&mut self) {
        self.device.volume_up();
    }

    fn volume_down(&mut self) {
        self.device.volume_down();
    }

    fn mute(&mut self) {
        self.device.volume_down();
        self.device.volume_down();
    }
}
```

This is a simplified example: it assumes two volume reductions are an acceptable approximation of muting. A production device interface should expose an explicit mute operation if that is part of the device capability.

The important point is that adding an abstraction variant does not require creating another implementation hierarchy.

The advanced remote can work with any type satisfying the `Device` contract.

### A more precise capability contract

The previous example reveals a design issue.

Muting is not necessarily equivalent to reducing the volume twice.

A device should ideally expose the operation it actually supports.

We can improve the implementation trait:

```rust
trait Device {
    fn power(&mut self);
    fn volume_up(&mut self);
    fn volume_down(&mut self);
    fn mute(&mut self);
}
```

Each device can now implement muting according to its own behaviour.

For example, a television might remember its previous volume and restore it when unmuted, while a radio might use a different internal mechanism.

The abstraction can still call `mute()` without knowing those details.

This illustrates an important design principle: an implementation interface should describe meaningful capabilities, not force every implementation to simulate an operation using unrelated methods.

## 6. Understanding the type hierarchy problem

Why is Bridge preferable to creating a type for every combination?

Suppose we have:

- \(A\) abstraction variants.
- \(I\) implementation variants.

A combined hierarchy may require up to:

\[
A \times I
\]

different combinations.

For example:

| Remote type | Device type |
|---|---|
| Basic | TV |
| Basic | Radio |
| Advanced | TV |
| Advanced | Radio |
| Smart | TV |
| Smart | Radio |

If we add another device, every remote variant may need another combination.

If we add another remote, every device may need another combination.

Bridge separates the two sets.

Instead of maintaining a separate type for each combination, we maintain:

- The abstraction variants.
- The implementation variants.
- The relationship between them.

This does not mean the total number of possible runtime combinations disappears.

It means the code no longer needs a separate concrete type for every combination.

The relationship is represented through composition.

### The Cartesian-product problem

The number of combinations grows multiplicatively.

Suppose a system has:

- 4 document editors.
- 5 storage backends.
- 3 rendering engines.

A combined hierarchy could require up to:

\[
4 \times 5 \times 3 = 60
\]

different combinations.

Separating these dimensions allows each family to be developed independently.

However, Bridge is not automatically the right solution for every system with multiple types.

The important question is whether the dimensions genuinely vary independently and whether the combinations need to be supported.

If only two fixed combinations exist and are unlikely to grow, a simpler design may be preferable.

## 7. Generic Bridge versus trait-object Bridge

The previous implementation used a generic parameter:

```rust
struct BasicRemote<D: Device> {
    device: D,
}
```

This is a form of static dispatch.

The concrete device type is known when the program is compiled.

Rust can generate specialized versions of generic code through monomorphization.

For example:

```rust
let mut tv_remote = BasicRemote::new(Tv {
    on: false,
    volume: 20,
});
```

The compiler knows that this particular remote uses `Tv`.

Likewise, a remote constructed with `Radio` has a different concrete type.

This approach is efficient and provides compile-time type checking.

But it has a limitation: a single generic value cannot hold arbitrary unrelated device types.

For runtime flexibility, we can use trait objects.

### Using `Box<dyn Device>`

```rust
struct DynamicRemote {
    device: Box<dyn Device>,
}

impl DynamicRemote {
    fn new(device: Box<dyn Device>) -> Self {
        Self { device }
    }

    fn toggle_power(&mut self) {
        self.device.power();
    }

    fn volume_up(&mut self) {
        self.device.volume_up();
    }
}
```

Now the abstraction stores a boxed trait object.

We can construct it with different device implementations:

```rust
fn main() {
    let tv = Box::new(Tv {
        on: false,
        volume: 20,
    });

    let radio = Box::new(Radio {
        on: false,
        volume: 10,
    });

    let mut tv_remote = DynamicRemote::new(tv);
    let mut radio_remote = DynamicRemote::new(radio);

    tv_remote.toggle_power();
    radio_remote.volume_up();
}
```

The concrete implementation is selected at runtime through the trait object.

This is dynamic dispatch.

The remote only knows that it has a `Device`.

It does not need to know whether the underlying value is a `Tv`, `Radio`, or another implementation.

### Static versus dynamic dispatch

| Generic implementation | Trait-object implementation |
|---|---|
| Uses static dispatch | Uses dynamic dispatch |
| Concrete type known at compile time | Concrete type can be selected at runtime |
| Usually allows inlining and monomorphization | Calls through a trait-object vtable |
| One concrete type per generic instantiation | Can hold different compatible implementations |
| No trait-object allocation required by the abstraction itself | `Box` allocates the stored value on the heap |

These are different trade-offs, not a ranking in which one approach is universally better.

Use generics when the concrete implementation can be known at compile time and static dispatch is appropriate.

Use trait objects when the application needs runtime selection, heterogeneous storage, or a stable boundary that hides concrete implementation types.

### Trait-object compatibility

A trait used as `dyn Device` must satisfy Rust's dyn-compatibility requirements.

For example, a trait with methods that require generic type parameters may not be usable as a trait object.

The simple `Device` trait is compatible because its methods do not require generic parameters or return `Self`.

When designing an implementation interface for dynamic dispatch, consider these constraints early.

See the [Rust Reference on dyn compatibility](https://doc.rust-lang.org/reference/items/traits.html#dyn-compatibility).

## 8. Borrowed implementations and ownership

The examples so far transfer ownership of the device into the remote.

This is appropriate when the remote should own and manage the device.

But sometimes the device already exists elsewhere.

For example, a device manager may own all connected devices, while remote controls only borrow them temporarily.

In that case, the abstraction can store a mutable reference.

```rust
struct BasicRemote<'a, D: Device> {
    device: &'a mut D,
}

impl<'a, D: Device> BasicRemote<'a, D> {
    fn new(device: &'a mut D) -> Self {
        Self { device }
    }

    fn toggle_power(&mut self) {
        self.device.power();
    }

    fn volume_up(&mut self) {
        self.device.volume_up();
    }
}
```

Usage:

```rust
fn main() {
    let mut tv = Tv {
        on: false,
        volume: 20,
    };

    {
        let mut remote = BasicRemote::new(&mut tv);
        remote.toggle_power();
        remote.volume_up();
    }

    // The mutable borrow has ended.
    // The TV can now be accessed directly.
}
```

The lifetime parameter `'a` expresses that the remote cannot outlive the device it borrows.

This is a useful design when another component owns the implementation.

### Choosing the ownership model

| Ownership model | Appropriate situation |
|---|---|
| Generic owned value `D` | The abstraction should own its implementation |
| Mutable reference `&mut D` | The implementation is owned elsewhere and must be modified |
| Shared reference `&D` | The implementation only needs shared access |
| `Box<dyn Device>` | Runtime-selected implementation with ownership transfer |
| `Arc<dyn Device + Send + Sync>` | Shared implementation across threads when thread-safety requirements are satisfied |

These are not interchangeable implementation details.

Ownership determines who controls the resource's lifetime and who is allowed to access or mutate it.

A good Bridge design makes this relationship explicit.

## 9. Bridge in real software systems

The remote-control example is useful because its two dimensions are easy to understand.

The same structure appears in many software architectures.

### A. Rendering systems

Imagine a graphical application supporting several rendering backends:

- OpenGL.
- Vulkan.
- Direct3D.
- A software renderer.

The application also supports different drawing abstractions:

- Shapes.
- Text.
- Images.
- Charts.

If each drawing abstraction is tied directly to one rendering backend, adding a new backend may require rewriting many drawing components.

Instead, define an implementation interface:

```rust
trait Renderer {
    fn draw_line(&mut self, x1: f32, y1: f32, x2: f32, y2: f32);
    fn draw_text(&mut self, text: &str, x: f32, y: f32);
}
```

An abstraction can hold a renderer and delegate operations to it.

```rust
struct Chart<R: Renderer> {
    renderer: R,
}

impl<R: Renderer> Chart<R> {
    fn new(renderer: R) -> Self {
        Self { renderer }
    }

    fn render(&mut self) {
        self.renderer.draw_text("Sales", 10.0, 10.0);
        self.renderer.draw_line(0.0, 20.0, 100.0, 20.0);
    }
}
```

The chart describes what should be drawn.

The renderer determines how those drawing operations are carried out.

The same chart abstraction can work with multiple renderer implementations.

A real rendering architecture may need a richer interface for buffers, textures, shaders, resource lifetimes, and command submission. The simplified example demonstrates the separation, not a complete graphics API.

### B. Storage systems

An application may support multiple storage implementations:

- Local filesystem.
- In-memory storage.
- Cloud object storage.
- Database-backed storage.

It may also have different high-level abstractions:

- Configuration storage.
- Document storage.
- Cache storage.

A bridge can separate the storage-facing operations from the high-level services.

The configuration service does not need to know how a cloud provider stores objects internally.

The storage implementation does not need to understand the application's configuration policies.

### C. Notification systems

An application may expose different notification abstractions:

- Immediate notification.
- Scheduled notification.
- Critical notification.

The implementation side may provide:

- Email.
- SMS.
- Push notifications.

Bridge can separate the notification policies from the delivery mechanisms.

For example, a critical notification abstraction could use different delivery implementations without requiring a separate critical-notification type for every provider.

This is especially useful when both notification policies and delivery mechanisms are expected to evolve.

## 10. Bridge and Strategy

Bridge and Strategy both use composition and interfaces.

They can look structurally similar, but their design intentions differ.

**Strategy** allows an algorithm or policy to be selected independently.

**Bridge** separates two dimensions of a design so both can vary independently.

Consider a file-processing application.

A Strategy might select a compression algorithm:

- Gzip.
- Zstandard.
- Brotli.

Bridge might separate document-processing abstractions from storage implementations:

- Document processor and local storage.
- Document processor and cloud storage.
- Image processor and local storage.
- Image processor and cloud storage.

The implementation technique can overlap.

Both patterns may use traits, generic parameters, or trait objects.

The distinction is the problem being solved.

Strategy focuses on interchangeable behaviour.

Bridge focuses on keeping independent dimensions of a system from becoming tightly coupled.

## 11. Bridge and Adapter

These patterns both connect components through interfaces, but they solve different design problems.

| Adapter | Bridge |
|---|---|
| Reconciles incompatible interfaces | Separates independently varying dimensions |
| Often introduced when integrating existing components | Usually designed as part of the architecture |
| Translates one interface into another | Defines a stable relationship between abstraction and implementation |
| Focuses on compatibility | Focuses on independent evolution |

Consider a payment application.

An external payment provider exposes an API that does not match the application's required payment interface.

An Adapter translates between them.

Now imagine the application supports multiple payment workflows and multiple payment providers, and both dimensions must evolve independently.

Bridge may help separate the workflow abstractions from the provider implementations.

They can also be used together.

A provider adapter could implement the interface expected by the implementation side of a Bridge.

## 12. When Bridge is unnecessary

Bridge is useful when two dimensions genuinely need to vary independently.

It is not necessary every time one struct contains another.

A simple composition relationship is not automatically the Bridge pattern.

Bridge may be unnecessary when:

- There is only one implementation and no realistic expectation of another.
- The abstraction and implementation always change together.
- A direct concrete dependency is simpler.
- A small number of fixed combinations can be represented with an enum.
- The abstraction adds no meaningful behaviour or separation.
- The resulting indirection makes the system harder to understand.

For example, if a program only supports one remote and one television implementation, creating separate abstraction and implementation hierarchies may be excessive.

A direct `Remote` struct containing a `Tv` could be perfectly reasonable.

Patterns should respond to design pressure, not be introduced simply because a system can be expressed through them.

## 13. Common mistakes

### 1. Confusing Bridge with ordinary composition

Composition is a general technique.

Bridge uses composition to deliberately separate two independently varying dimensions.

A struct containing another struct is not automatically Bridge.

### 2. Creating an unnecessarily large implementation interface

The implementation interface should expose the capabilities the abstraction actually requires.

Adding unrelated operations makes implementations harder to write and increases coupling.

### 3. Making the abstraction depend on concrete implementations

If `AdvancedRemote` directly depends on `Tv`, it loses the flexibility Bridge is intended to provide.

Depend on the implementation contract when independent implementations are required.

### 4. Using trait objects everywhere

Dynamic dispatch is useful when runtime flexibility is required.

If the concrete type is known at compile time, generics may provide a simpler and more efficient solution.

### 5. Ignoring ownership and resource lifetimes

A remote that owns a device has a different lifecycle from a remote that borrows a device managed elsewhere.

Choose the ownership model deliberately.

### 6. Treating Bridge and Strategy as identical

Both may use interchangeable implementations, but their design intentions differ.

Strategy selects a behaviour or algorithm.

Bridge separates independent dimensions of a design.

### 7. Introducing Bridge too early

If there is no meaningful pressure from independent variation, Bridge can add unnecessary layers.

Start with the simplest design that satisfies the actual requirements.

## Exercises

1. **Remote controls:** Extend the example with a `Projector` implementation. Verify that the existing basic remote works without modification.

2. **Advanced abstraction:** Add an advanced remote with a `mute` operation. Design the implementation interface so muting is supported correctly by all devices.

3. **Static versus dynamic dispatch:** Implement a generic remote and a trait-object remote. Explain when each approach is more appropriate.

4. **Rendering system:** Design a drawing abstraction that works with two rendering backends. Identify which types belong to the abstraction side and which belong to the implementation side.

5. **Storage system:** Design a document service that can work with local and cloud storage implementations. Explain how Bridge allows the service and storage implementations to evolve independently.

6. **Ownership:** Modify a remote so it borrows a device rather than owning it. Explain the role of the lifetime parameter.

7. **Pattern comparison:** A system needs to integrate an existing API whose methods do not match the application's interface. Should you use Adapter or Bridge? Explain the design pressure.

8. **Architecture review:** A program supports three document formats and four storage backends. It currently has twelve separate concrete classes. Redesign the structure using Bridge and explain how adding another format or backend affects the architecture.

## Chapter summary

Bridge separates an abstraction from its implementation so both can evolve independently.

The abstraction defines the higher-level operations exposed to the application.

The implementation provides the underlying capabilities used by those operations.

In Rust, Bridge is commonly implemented through:

- Traits defining implementation contracts.
- Structs representing abstraction variants.
- Composition to connect abstractions with implementations.
- Generics for static dispatch.
- Trait objects for runtime-selected implementations.
- References and smart pointers for explicit ownership and sharing.

The main benefit is avoiding a hierarchy that grows through every combination of two independent dimensions.

Bridge does not eliminate the combinations a system can support. It eliminates the need to encode each combination as a separate concrete type.

Use it when abstraction and implementation are expected to change independently. If a simpler design already expresses the relationship clearly, prefer that instead.

## Further reading

- *Design Patterns: Elements of Reusable Object-Oriented Software* — Erich Gamma, Richard Helm, Ralph Johnson, and John Vlissides (Bridge).
- [The Rust Book — Traits](https://doc.rust-lang.org/book/ch10-02-traits.html).
- [The Rust Book — Trait Objects](https://doc.rust-lang.org/book/ch18-02-trait-objects.html).
- [The Rust Reference — Dyn Compatibility](https://doc.rust-lang.org/reference/items/traits.html#dyn-compatibility).
- [The Rust Reference — Generics](https://doc.rust-lang.org/reference/items/generics.html).
- Chapter 6: Interfaces, Dependency Inversion, and Dependency Injection.
- Chapter 13: Adapter: Making Interfaces Collaborate.
- Chapter 28: Strategy: Selecting a Rule Independently.