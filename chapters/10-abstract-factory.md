# Chapter 10

# Abstract Factory: Coordinating a Family of Implementations

## Learning objectives

- recognize when products must vary as a family;
- prevent incompatible combinations;
- use enums, traits, associated types, and parameterized constructors;
- evaluate compile-time versus runtime product families;
- distinguish Abstract Factory from separate factory functions.

## The form that mixes incompatible products

A cross-platform application needs buttons and dialogs. Mixing a Windows button with a Unix dialog produces an interface that looks inconsistent and may rely on incompatible lifecycle assumptions.

```rust
trait Button { fn render(&self); }
trait Dialog { fn render(&self); }

struct WindowsButton;
impl Button for WindowsButton { fn render(&self) { println!("Windows button"); } }

struct UnixButton;
impl Button for UnixButton { fn render(&self) { println!("Unix button"); } }

struct WindowsDialog;
impl Dialog for WindowsDialog { fn render(&self) { println!("Windows dialog"); } }

struct UnixDialog;
impl Dialog for UnixDialog { fn render(&self) { println!("Unix dialog"); } }
```

The problem is not just creating one widget; the design must coordinate a family. Abstract Factory can connect family-compatible implementations.

## Trait family

```rust
trait GuiFactory {
    fn button(&self) -> Box<dyn Button>;
    fn dialog(&self) -> Box<dyn Dialog>;
}

struct WindowsFactory;
impl GuiFactory for WindowsFactory {
    fn button(&self) -> Box<dyn Button> { Box::new(WindowsButton) }
    fn dialog(&self) -> Box<dyn Dialog> { Box::new(WindowsDialog) }
}

struct UnixFactory;
impl GuiFactory for UnixFactory {
    fn button(&self) -> Box<dyn Button> { Box::new(UnixButton) }
    fn dialog(&self) -> Box<dyn Dialog> { Box::new(UnixDialog) }
}

fn draw_window(factory: &dyn GuiFactory) {
    factory.button().render();
    factory.dialog().render();
}

fn main() { draw_window(&WindowsFactory); }
```

The factory has no ability to create a randomly mismatched family within the application. The concrete factory determines both products.

## Associated types

Associated types expose concrete products while keeping the family under one trait:

```rust
trait TypedGuiFactory {
    type Button: Button;
    type Dialog: Dialog;

    fn button(&self) -> Self::Button;
    fn dialog(&self) -> Self::Dialog;
}

impl TypedGuiFactory for WindowsFactory {
    type Button = WindowsButton;
    type Dialog = WindowsDialog;

    fn button(&self) -> Self::Button { WindowsButton }
    fn dialog(&self) -> Self::Dialog { WindowsDialog }
}

fn draw_typed<F: TypedGuiFactory>(factory: &F) {
    factory.button().render();
    factory.dialog().render();
}
```

Associated types allow generic code to know exact result types. They are useful when allocations and dynamic dispatch should be avoided.

## Enum family

When families are closed and only one implementation exists per variant, an enum can represent the family directly:

```rust
enum PlatformWidget {
    Windows(WindowsButton, WindowsDialog),
    Unix(UnixButton, UnixDialog),
}

impl PlatformWidget {
    fn render(&self) {
        match self {
            PlatformWidget::Windows(button, dialog) => {
                button.render(); dialog.render();
            }
            PlatformWidget::Unix(button, dialog) => {
                button.render(); dialog.render();
            }
        }
    }
}
```

This is more direct if the two or three known families should change together. It loses the ability for plugins to add families at runtime.

## Runtime family selection

A factory can choose a concrete family from configuration:

```rust
#[derive(Clone, Copy)]
enum UiPlatform { Windows, Unix }

fn gui_factory(platform: UiPlatform) -> Box<dyn GuiFactory> {
    match platform {
        UiPlatform::Windows => Box::new(WindowsFactory),
        UiPlatform::Unix => Box::new(UnixFactory),
    }
}

fn main() {
    let factory = gui_factory(UiPlatform::Unix);
    draw_window(factory.as_ref());
}
```

The factory is dynamic but the family remains coupled: Unix creates only Unix products.

## Generic family containers

```rust
struct Application<F: GuiFactory> {
    factory: F,
}

impl<F: GuiFactory> Application<F> {
    fn draw(&self) {
        self.factory.button().render();
        self.factory.dialog().render();
    }
}
```

This generic form is monomorphic for a particular factory type. Trait-object factory arguments are an alternative when family selection occurs at runtime.

## The invariant

The central invariant is: products created by one factory belong to the same family. This is architectural, not just visual. A document importer and exporter may share dialect, authentication, and format capabilities. If `create_reader` and `create_writer` can be selected independently, a factory family might be an artificial wrapper.

## Trade-offs

- Trait families support runtime substitution and polymorphic products.
- Associated types preserve exact concrete types and compile-time dispatch.
- Enums prevent mismatched combinations with ordinary pattern matching.
- Each concrete factory must implement every product.
- A family that is too broad forces unrelated implementations.

## Java comparison

The GoF Abstract Factory is traditionally implemented as a factory interface with several `create...` methods. Rust changes the idiom through associated types and enums. The design intent remains family consistency.

## Common mistakes

- Returning unrelated products just because they share a factory name.
- Using two independent factory arguments that may disagree.
- Allowing families to grow without a compatibility test.
- Creating one trait method per platform rather than one family trait.
- Treating a factory family as a plugin registry without lifecycle rules.

## Exercises

1. Model database drivers and migrations as a family.
2. Prevent a Unix button from being paired with a Windows dialog using associated types.
3. Implement a runtime platform factory from configuration.
4. Add a family test that creates and renders all products.
5. Explain when separate `create_reader` and `create_writer` functions are better.

## Chapter summary

Abstract Factory solves family coordination, not merely object creation. Rust can express it with trait-object factories, associated types, or enums. Choose associated types or generics for compile-time family preservation and trait objects for runtime families.

## Further reading

- Gang of Four Abstract Factory.
- Rust associated types and generic associated types.
- Factory Method in Chapter 9.
