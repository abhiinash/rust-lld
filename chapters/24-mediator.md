# Chapter 24

# Mediator: Making Collaboration Explicit

## Learning objectives
- centralize complex peer-to-peer collaboration;
- reduce direct component references;
- use typed events and commands;
- avoid a mediator that becomes a god object;
- distinguish mediator from event bus and observer.

## The form where every control knows every other control

A dialog contains submit, cancel, and field validation controls. Each control reaches others directly, creating a dense graph.

```rust
trait Interaction { fn submit(&mut self) -> Result<(), &'static str>; }

#[derive(Default)]
struct DialogMediator { name_valid: bool }

impl DialogMediator {
    fn name_changed(&mut self, name: &str) { self.name_valid = !name.is_empty(); }
    fn submit(&mut self) -> Result<(), &'static str> {
        if self.name_valid { Ok(()) } else { Err("name required") }
    }
}

fn main() {
    let mut dialog = DialogMediator::default();
    dialog.name_changed("Ada");
    assert!(dialog.submit().is_ok());
}
```

The mediator owns collaboration rules. Controls communicate state changes instead of knowing every peer implementation.

## Typed events

```rust
#[derive(Debug, Clone)]
enum UiEvent { NameChanged(String), SubmitRequested }

#[derive(Default)]
struct Dialog { name_valid: bool, submitted: bool }

impl Dialog {
    fn on_event(&mut self, event: UiEvent) -> Result<(), &'static str> {
        match event {
            UiEvent::NameChanged(name) => { self.name_valid = !name.is_empty(); Ok(()) }
            UiEvent::SubmitRequested => if self.name_valid { self.submitted = true; Ok(()) } else { Err("name required") },
        }
    }
}
```

This makes interactions a protocol and simplifies testing.

## When mediator is wrong

- Components have a simple return dependency.
- The mediator receives every domain operation.
- Event ordering becomes implicit.
- A module boundary or workflow service is clearer.

## Exercises
1. Add a shipping and billing address form.
2. Add enabled/disabled button state.
3. Compare a mediator with direct peer references.
4. Separate domain validation from UI coordination.
5. Test event sequences.

## Chapter summary

Mediator centralizes nontrivial collaboration and gives peers a smaller protocol. Rust event enums and workflow services are common idioms. Keep domain responsibilities out of the UI mediator unless the collaboration itself is the domain.
