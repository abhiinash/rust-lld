# Chapter 24

# Mediator: Making Collaboration Explicit

## Learning objectives

By the end of this chapter, you should be able to:

- Recognize when direct communication between components creates excessive coupling.
- Explain the purpose and structure of the Mediator pattern.
- Centralize collaboration without centralizing every responsibility.
- Design typed events and commands for component communication.
- Implement a mediator using Rust structs, enums, and ownership.
- Distinguish a mediator from Observer, an event bus, and a workflow service.
- Understand the risks of a mediator becoming a god object.
- Evaluate event ordering, state ownership, testing, and error handling.

---

## 1. The form where every control knows every other control

Imagine a registration dialog containing:

- A name field.
- An email field.
- A password field.
- A submit button.
- A cancel button.
- A status message.

The submit button should become enabled only when the required fields are valid.

The status message should display validation errors.

The password field might display a strength indicator.

The cancel button should close the dialog and discard its temporary state.

These interactions are not particularly complicated individually. The problem appears when every component starts communicating directly with the others.

For example:

- The name field informs the submit button when its value changes.
- The email field informs the submit button when its value changes.
- The submit button asks both fields for their current values.
- The submit button informs the status message when validation fails.
- The cancel button informs the fields that they should reset.
- The password field communicates with the submit button and strength indicator.

Each component gradually becomes aware of several other components.

This creates a dense dependency graph.

<text>**Without a mediator**</text>

```text
       Name Field ───────── Email Field
          │   \               │
          │    \              │
          ▼     ▼             ▼
      Submit Button ◄──── Status Message
          ▲
          │
      Password Field
          ▲
          │
      Cancel Button
```

The diagram is illustrative: the exact dependencies depend on the implementation. The important problem is that communication paths multiply as interactions grow.

Changing one component may require modifying several others.

Testing a single control may require constructing much of the dialog because its dependencies are spread across the system.

The question becomes:

**What if the controls did not need to know about one another at all?**

Instead of communicating directly, they could report what happened to a coordinating component. That component would decide which other components should react.

This is the central idea behind the Mediator pattern.

---

## 2. The Mediator pattern

The Mediator pattern introduces an object that encapsulates how a group of components interact.

Instead of components communicating directly with one another, they communicate through the mediator.

The mediator coordinates their collaboration.

<text>**With a mediator**</text>

```text
       Name Field ───────┐
                         │
       Email Field ──────┤
                         │
       Password Field ───┤
                         ▼
                   ┌───────────┐
                   │ Mediator  │
                   └───────────┘
                    │    │    │
                    ▼    ▼    ▼
                 Submit Status Cancel
                 Button Message Button
```

The important change is not simply that a new object has been introduced.

It is that the communication relationships have changed.

Before:

- Components need knowledge of their peers.
- Collaboration rules are distributed.
- Changes can propagate across several components.

After:

- Components report relevant events.
- The mediator decides how the group responds.
- Individual components can remain focused on their own responsibilities.

The mediator becomes the owner of the *collaboration rules*, not necessarily the owner of every responsibility in the system.

### The classic structure

The pattern has a few important roles:

| Role | Responsibility |
|---|---|
| Mediator | Defines and coordinates interactions |
| Colleague / Component | Participates in the interaction |
| Concrete Mediator | Implements the actual coordination rules |

For the registration dialog:

- The dialog mediator coordinates the form.
- The name and email fields are participating components.
- The submit button and status message are also participating components.
- The concrete mediator implements the rules that connect them.

A mediator should have a clear boundary. A mediator for one dialog should not automatically become the mediator for every interaction in an entire application.

---

## 3. A first Rust implementation

Rust does not require a special language feature for the Mediator pattern.

Structs can represent the mediator and participating components. Enums can represent events. Methods can implement the coordination rules.

Let's start with a small example similar to the original design.

```rust
trait Interaction {
    fn submit(&mut self) -> Result<(), &'static str>;
}

#[derive(Default)]
struct DialogMediator {
    name_valid: bool,
}

impl DialogMediator {
    fn name_changed(&mut self, name: &str) {
        self.name_valid = !name.is_empty();
    }

    fn submit(&mut self) -> Result<(), &'static str> {
        if self.name_valid {
            Ok(())
        } else {
            Err("name required")
        }
    }
}

fn main() {
    let mut dialog = DialogMediator::default();

    dialog.name_changed("Ada");

    assert!(dialog.submit().is_ok());
}
```

The mediator receives a name-change notification and updates its internal validation state.

When submission is requested, it checks that state.

The caller does not need to know how the mediator tracks validation.

This example is intentionally small, but it illustrates the core relationship.

There is one limitation: the mediator currently represents the entire interaction as a single boolean. A real form needs to coordinate several pieces of state and communicate outcomes to the appropriate components.

Let's build a more complete version.

---

## 4. Typed events: defining a communication protocol

A component should not need to know which other component will respond to an event.

It only needs to describe what happened.

Rust enums are particularly useful for representing these events because they make the communication protocol explicit.

Consider:

```rust
#[derive(Debug)]
enum UiEvent {
    NameChanged(String),
    EmailChanged(String),
    SubmitRequested,
    CancelRequested,
}
```

These variants describe the events that the dialog understands.

Each variant represents a different occurrence:

- `NameChanged` carries the new name.
- `EmailChanged` carries the new email address.
- `SubmitRequested` communicates an intention to submit.
- `CancelRequested` communicates an intention to cancel.

The event type is a small language describing interactions inside the dialog.

This has several benefits:

1. The mediator can handle events through exhaustive pattern matching.
2. Event payloads are explicit and typed.
3. Invalid event representations become harder to construct.
4. The communication protocol can be inspected independently of the UI implementation.

An event is not necessarily a command to perform an operation.

A useful distinction is:

- An *event* describes something that happened.
- A *command* requests that something happen.

For example:

- `NameChanged("Ada")` describes a change.
- `SubmitRequested` asks the dialog to attempt submission.

In larger systems, maintaining this distinction can make communication contracts easier to understand.

---

## 5. A dialog mediator with explicit component state

Let's represent the dialog's components as separate state-holding structs.

```rust
#[derive(Default)]
struct NameField {
    value: String,
}

#[derive(Default)]
struct EmailField {
    value: String,
}

#[derive(Default)]
struct SubmitButton {
    enabled: bool,
}

#[derive(Default)]
struct StatusMessage {
    text: String,
}
```

These types represent the state relevant to the interaction.

They do not contain references to one another.

For example, `NameField` does not need a reference to `SubmitButton`. It simply stores its own value.

The mediator owns these components and coordinates their state.

### Defining the mediator

```rust
#[derive(Default)]
struct DialogMediator {
    name: NameField,
    email: EmailField,
    submit: SubmitButton,
    status: StatusMessage,
}
```

The mediator owns the participating component states.

This ownership relationship is deliberate:

- The dialog controls the lifetime of its fields.
- The fields do not need to own one another.
- The mediator can coordinate updates through ordinary mutable access.
- The dialog's state cannot accidentally outlive its mediator.

This is a straightforward ownership model. There is no need for `Rc<RefCell<_>>`, `Arc<Mutex<_>>`, or other shared-ownership machinery because all components are coordinated through one mutable owner.

### Defining outcomes and errors

The mediator should communicate what happened when an interaction is handled.

```rust
#[derive(Debug, PartialEq)]
enum DialogAction {
    Submit {
        name: String,
        email: String,
    },
    Cancel,
}

#[derive(Debug, PartialEq)]
enum DialogError {
    IncompleteForm,
}
```

`DialogAction` represents an outcome that the surrounding application can act upon.

`DialogError` represents a failure to complete a requested interaction.

The distinction is useful because the mediator coordinates the dialog but does not necessarily perform the application's actual registration operation.

### Handling events

```rust
impl DialogMediator {
    fn handle(
        &mut self,
        event: UiEvent,
    ) -> Result<Option<DialogAction>, DialogError> {
        match event {
            UiEvent::NameChanged(name) => {
                self.name.value = name;
                self.update_submit_state();
                Ok(None)
            }

            UiEvent::EmailChanged(email) => {
                self.email.value = email;
                self.update_submit_state();
                Ok(None)
            }

            UiEvent::SubmitRequested => {
                if !self.submit.enabled {
                    self.status.text =
                        "Complete the required fields".to_owned();

                    return Err(DialogError::IncompleteForm);
                }

                self.status.text = "Ready to submit".to_owned();

                Ok(Some(DialogAction::Submit {
                    name: self.name.value.clone(),
                    email: self.email.value.clone(),
                }))
            }

            UiEvent::CancelRequested => {
                self.status.text = "Cancelled".to_owned();

                Ok(Some(DialogAction::Cancel))
            }
        }
    }

    fn update_submit_state(&mut self) {
        let name_valid = !self.name.value.trim().is_empty();

        let email_valid = self.email.value.contains('@');

        self.submit.enabled = name_valid && email_valid;
    }
}
```

Let's examine the responsibilities.

**The `handle()` method is the coordination boundary.**

It receives an event and decides what should happen.

**The fields retain their own state.**

The mediator does not need to make every field aware of every other field.

**The submit state is derived from the field values.**

When either value changes, the mediator recalculates whether submission is permitted.

**Submission produces an action rather than directly registering a user.**

The surrounding application can receive that action and decide how to execute the actual registration workflow.

The email check is intentionally simplified. A production application should use an appropriate validation policy rather than treating the presence of `@` as proof of a valid email address.

### Driving the mediator

```rust
fn main() {
    let mut dialog = DialogMediator::default();

    assert_eq!(
        dialog.handle(UiEvent::SubmitRequested),
        Err(DialogError::IncompleteForm)
    );

    dialog
        .handle(UiEvent::NameChanged("Ada".to_owned()))
        .unwrap();

    dialog
        .handle(UiEvent::EmailChanged("ada@example.com".to_owned()))
        .unwrap();

    let action = dialog
        .handle(UiEvent::SubmitRequested)
        .unwrap();

    assert_eq!(
        action,
        Some(DialogAction::Submit {
            name: "Ada".to_owned(),
            email: "ada@example.com".to_owned(),
        })
    );
}
```

The caller communicates with the mediator through events and receives an outcome.

It does not need to coordinate the fields itself.

This is the central benefit: collaboration rules have one explicit location.

---

## 6. Understanding the Rust design decisions

The example uses several Rust features to express the pattern.

### Enums instead of loosely structured messages

`UiEvent` is an enum rather than a string-based message.

This means the mediator can match every supported event explicitly.

If a new event is introduced, such as `PasswordChanged`, the compiler can help identify match expressions that need updating.

This is preferable to relying on arbitrary string identifiers and loosely typed payloads.

### Ownership instead of shared mutable state

The mediator owns the fields and button state.

A common mistake when implementing this pattern in Rust is to give every component a shared reference to every other component using `Rc<RefCell<_>>`.

That can recreate the original coupling problem in a more complicated form.

Shared ownership is sometimes necessary, but it should not be introduced simply because several components participate in one interaction.

When one coordinator naturally owns the interaction, ordinary ownership and mutable borrowing are often sufficient.

### Why clone the values when producing `DialogAction`?

The mediator owns the form's strings.

The returned `DialogAction` should contain owned values so that the surrounding application can retain them after handling the event.

Cloning the strings creates those independent owned values.

An alternative design could move values out of the dialog, but that would change the dialog's state and might require resetting or reconstructing its fields.

The choice depends on the desired lifecycle of the form.

This is a small example of how ownership decisions affect API behaviour.

### Why return an action?

The mediator should not automatically become responsible for every operation triggered by the dialog.

Its responsibility is to coordinate the components and determine what action should follow.

The application can execute that action through a service or another component.

This creates a useful boundary between UI coordination and application behaviour.

---

## 7. Mediator versus direct communication

A mediator is not automatically better than direct communication.

Consider a simple component that needs to call a single service to retrieve a value.

Introducing a mediator just to forward that call would add another abstraction without solving a meaningful design problem.

The pattern becomes useful when multiple components participate in a nontrivial interaction.

Compare the two designs.

| Concern | Direct communication | Mediator |
|---|---|---|
| Component knowledge | Components know relevant peers | Components know a coordination interface |
| Interaction rules | Distributed across components | Centralized within a defined boundary |
| Adding a participant | May require changing several components | Often requires updating the mediator |
| Testing | May require constructing several peers | Coordination can be tested directly |
| Complexity | Low for simple interactions | Additional abstraction and coordination logic |

The mediator reduces one form of coupling, but it introduces another dependency: participating components depend on the mediator's protocol.

That is a trade-off, not the elimination of dependencies.

The goal is to make dependencies easier to understand and change.

---

## 8. Mediator versus Observer

Mediator and Observer are often confused because both can involve events and indirect communication.

However, they address different design pressures.

### Observer

Observer establishes a relationship in which one subject notifies registered observers when something changes.

For example:

```text
              Subject
                 │
          Notification
           /     |     \
          ▼      ▼      ▼
       Observer Observer Observer
```

The subject generally does not need to know the detailed behaviour of each observer.

Observers receive notifications and react independently.

### Mediator

Mediator coordinates a group of components and determines how their interactions should work.

```text
       Component A
             │
             ▼
          Mediator
          /      \
         ▼        ▼
   Component B  Component C
```

The mediator is not merely broadcasting that something happened. It is coordinating the response of the group.

### The practical distinction

Imagine an email notification system.

When a user changes their profile:

- An email notification service receives a notification.
- An analytics service records the change.
- A search index updates its stored representation.

This is naturally described using Observer-style notification or event-driven architecture.

Now imagine a checkout dialog:

- Changing the address affects shipping options.
- Changing the shipping option affects available delivery dates.
- Changing the delivery date affects the summary.
- Submission depends on the validity of several fields.

These rules form a coordinated interaction. A mediator can own that coordination.

### Comparison

| Aspect | Mediator | Observer |
|---|---|---|
| Main purpose | Coordinate interactions | Notify interested observers |
| Relationship | Components communicate through a coordinator | A subject notifies observers |
| Control flow | Often coordinated centrally | Often distributed among observers |
| Typical example | Dialog or workflow coordination | Notifications and subscriptions |
| Main risk | Mediator becomes too large | Notification flow becomes difficult to trace |

The two patterns can coexist.

A mediator might publish an event after completing a workflow, allowing observers to react without becoming part of the mediator's internal coordination logic.

---

## 9. Mediator versus an event bus

The presence of typed events does not automatically make an implementation a Mediator.

An event bus is a communication mechanism through which producers publish messages and consumers subscribe to them.

A simplified event bus looks like this:

```text
 Producer A ───┐
               │
 Producer B ───┼──► Event Bus ───► Subscriber X
               │              └──► Subscriber Y
 Producer C ───┘
```

The event bus generally provides message distribution.

It does not necessarily own the business rules that determine how the components should collaborate.

A mediator, by contrast, explicitly coordinates interactions.

### Event bus characteristics

An event bus may provide:

- Multiple subscribers.
- Topic-based subscriptions.
- Message routing.
- Queued delivery.
- Asynchronous processing.
- Decoupled producers and consumers.

### Mediator characteristics

A mediator may provide:

- Coordination rules.
- Validation of interaction sequences.
- State-dependent decisions.
- Explicit orchestration.
- A defined protocol between participating components.

A mediator can internally use an event queue or event bus, but the concepts should not be treated as interchangeable.

An event bus answers:

*How does a message reach its subscribers?*

A mediator answers:

*How should these components collaborate?*

This distinction becomes increasingly important in larger applications.

---

## 10. When the mediator becomes a god object

The Mediator pattern has a significant failure mode.

Because the mediator coordinates interactions, developers may gradually move unrelated responsibilities into it.

A dialog mediator might initially handle:

- Field changes.
- Button state.
- Validation feedback.
- Submission requests.

Later, it may also acquire:

- Database access.
- User authentication.
- Email delivery.
- Payment processing.
- Logging configuration.
- Navigation.
- Application-wide state management.

Eventually, the mediator becomes a god object: a component that knows too much and owns too many responsibilities.

This simply replaces a network of tightly coupled components with one excessively complicated component.

The pattern has failed to establish a useful boundary.

### Keep the mediator focused

A better separation is:

| Responsibility | Appropriate component |
|---|---|
| Field values | Form fields |
| Dialog interaction rules | Dialog mediator |
| Registration validation | Domain or application validation |
| User persistence | User repository |
| Email delivery | Notification service |
| Workflow execution | Application service |
| UI navigation | Application or presentation layer |

The mediator can coordinate a request without implementing every operation involved in that request.

For example, after receiving a successful `Submit` action, the surrounding application can call a registration service.

The mediator should not need to know how the database stores users or how email delivery works.

### A useful boundary test

Ask:

**If I replace the dialog with a different interface, should this logic still exist?**

If the answer is yes, the logic may belong in an application or domain component rather than the UI mediator.

For example:

- Whether two password values match is a domain or validation rule.
- Whether the submit button is enabled is a UI coordination rule.
- Whether a registration request is persisted is an application responsibility.

This separation prevents the mediator from becoming a dumping ground.

---

## 11. Event ordering and state consistency

When a mediator handles several events, their order can affect the final result.

Consider:

```text
NameChanged("Ada")
EmailChanged("ada@example.com")
SubmitRequested
```

This sequence should permit submission.

But consider:

```text
SubmitRequested
NameChanged("Ada")
EmailChanged("ada@example.com")
```

The first submission attempt should fail because the required fields have not yet been populated.

The mediator's behaviour depends on its current state when each event arrives.

This is not inherently a problem. It is part of the interaction protocol.

However, it should be explicit.

### Questions worth considering

- Are events processed immediately or queued?
- Can multiple events arrive before the previous event is handled?
- Does the mediator preserve the order of events?
- What happens if an event is duplicated?
- Can an event arrive after the dialog has been cancelled?
- Should a failed submission change the dialog state?
- Can multiple submission requests be processed concurrently?

These questions become particularly important when moving beyond a simple synchronous dialog.

### Re-entrancy

Re-entrancy occurs when a component is entered again before its earlier operation has completed.

For example, a mediator might trigger a callback that synchronously causes another event to be sent back into the same mediator.

If the mediator is in the middle of updating several pieces of state, the second event could observe a partially updated state.

One way to avoid this is to make state transitions atomic at the level of the mediator's public operations: finish updating the relevant state before invoking external callbacks.

Another approach is to queue events and process them sequentially.

The correct approach depends on the application's execution model.

Do not invoke arbitrary external callbacks while holding mutable borrows or locks unless the re-entrancy and locking behaviour is deliberately understood.

### Concurrency

A mediator does not automatically provide thread safety.

The example in this chapter uses a single mutable owner and synchronous method calls.

If multiple threads need to submit events, the architecture may use message passing, a channel, or a synchronized shared coordinator.

Those choices introduce additional concerns:

- Ordering.
- Queue capacity.
- Backpressure.
- Shutdown.
- Failure handling.
- Ownership of messages.

These are broader systems-design topics and will become more important in the later chapters on message passing, actors, and bounded communication.

---

## 12. Testing mediator behaviour

A mediator's interaction rules should be testable without requiring a graphical interface.

The `DialogMediator` implementation can be tested directly.

For example:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn submission_requires_valid_fields() {
        let mut dialog = DialogMediator::default();

        let result = dialog.handle(UiEvent::SubmitRequested);

        assert_eq!(result, Err(DialogError::IncompleteForm));
    }

    #[test]
    fn valid_fields_enable_submission() {
        let mut dialog = DialogMediator::default();

        dialog
            .handle(UiEvent::NameChanged("Ada".to_owned()))
            .unwrap();

        dialog
            .handle(UiEvent::EmailChanged("ada@example.com".to_owned()))
            .unwrap();

        let result = dialog.handle(UiEvent::SubmitRequested);

        assert_eq!(
            result,
            Ok(Some(DialogAction::Submit {
                name: "Ada".to_owned(),
                email: "ada@example.com".to_owned(),
            }))
        );
    }

    #[test]
    fn cancel_produces_cancel_action() {
        let mut dialog = DialogMediator::default();

        let result = dialog.handle(UiEvent::CancelRequested);

        assert_eq!(result, Ok(Some(DialogAction::Cancel)));
    }
}
```

These tests verify the coordination behaviour.

They do not require a window, browser, or graphical toolkit.

A larger application can separately test whether its UI controls correctly translate user interactions into `UiEvent` values.

This creates two different testing boundaries:

1. UI tests verify that user interactions produce the expected events.
2. Mediator tests verify that those events produce the expected coordination outcomes.

The distinction keeps tests focused.

---

## 13. Alternative implementations

A mediator does not always need to be a concrete struct that owns every component.

The design should match the complexity and ownership requirements of the system.

### 13.1 A simple coordinator function

For a small interaction, a function may be sufficient.

```rust
fn can_submit(name: &str, email: &str) -> bool {
    !name.trim().is_empty() && email.contains('@')
}
```

If there is no meaningful interaction state to coordinate, introducing a dedicated mediator object may be unnecessary.

### 13.2 A trait-based mediator

When several components need to interact with different mediator implementations, a trait can define the communication boundary.

```rust
trait DialogMediator {
    fn name_changed(&mut self, name: &str);
    fn email_changed(&mut self, email: &str);
    fn submit_requested(&mut self) -> Result<(), DialogError>;
}
```

A UI component can depend on the trait rather than a particular concrete mediator.

This is useful when:

- Different dialog implementations need different coordination rules.
- The component is part of a reusable library.
- The mediator needs to be replaced in tests.
- Runtime polymorphism is required.

However, do not introduce a trait solely because the pattern has the word Mediator in its name. A concrete struct is often simpler.

### 13.3 Message-passing mediator

In a concurrent or asynchronous system, components may send messages to a coordinator instead of calling its methods directly.

Conceptually:

```text
Component A ──┐
              │
Component B ──┼──► Message Queue ──► Coordinator
              │
Component C ──┘
```

The coordinator receives messages and updates the system state.

This begins to overlap with actor-style architecture.

The key difference is that message passing is a communication mechanism, while the mediator remains the component responsible for coordination.

The later chapters on message passing and actor-based design explore these architectures in more depth.

---

## 14. When to use the Mediator pattern

### Use a mediator when:

- Several components participate in a coordinated interaction.
- Direct peer references create a complicated dependency graph.
- Interaction rules are scattered across multiple components.
- Components need to remain independently replaceable.
- A workflow has state-dependent coordination rules.
- The collaboration can be described through a clear protocol.
- Testing the coordination separately would be valuable.

### Avoid a mediator when:

- Components have only one or two simple dependencies.
- A direct function call is clearer.
- The mediator would only forward messages without adding coordination.
- The interaction is better represented by a domain service or application service.
- An event bus or Observer relationship better describes the communication.
- The mediator would need to understand unrelated application subsystems.

A mediator is useful when it simplifies collaboration. It is unnecessary when it only adds another layer.

---

## 15. Common mistakes

### Mistake 1: Centralizing every responsibility

The mediator should coordinate components, not become responsible for every operation in the application.

Keep domain logic, persistence, networking, and unrelated workflows in appropriate components.

### Mistake 2: Replacing direct coupling with an oversized protocol

An event enum can become enormous if unrelated components and workflows share one global protocol.

Prefer smaller, purpose-specific event types.

A dialog should not need to understand the event vocabulary of an entire application.

### Mistake 3: Treating the mediator as an event bus

A mediator is responsible for collaboration rules. A message-distribution mechanism does not automatically provide those rules.

Use the right abstraction for the problem.

### Mistake 4: Introducing unnecessary shared ownership

A mediator that naturally owns its participating state does not need `Rc<RefCell<_>>` merely to let components communicate.

Start with ordinary ownership and borrowing.

Introduce shared ownership only when the actual lifecycle and access requirements justify it.

### Mistake 5: Hiding important event ordering

If the order of events changes the system's behaviour, document and test that ordering.

Do not assume that every event source will always deliver messages in the order the UI happens to produce them.

### Mistake 6: Putting domain validation inside a UI mediator

The mediator may coordinate whether the submit button is enabled.

But important domain invariants must also be enforced at the appropriate application or domain boundary.

A user should not be able to bypass a business rule simply by calling a service without using the UI.

---

## 16. Exercises

### Exercise 1: Extend the registration dialog

Add a password field to the dialog.

Requirements:

- Represent password changes using a typed event.
- Track whether the password satisfies a simple validation rule.
- Update the submit button state.
- Ensure the password is not included in status messages.

Explain which state belongs to the field and which decisions belong to the mediator.

### Exercise 2: Add a shipping and billing address form

Design a mediator for a form with:

- Shipping address.
- Billing address.
- A checkbox indicating that both addresses are the same.
- A submit button.

When the checkbox is enabled, changing the shipping address should update the effective billing address.

Implement the interaction protocol and explain why direct field-to-field communication might create unnecessary coupling.

### Exercise 3: Add enabled and disabled button state

Extend the dialog so that the submit button is enabled only when all required fields are valid.

Test the following sequences:

1. Submit with empty fields.
2. Enter a name.
3. Enter an email.
4. Clear the name.
5. Enter the name again.
6. Submit successfully.

Explain why testing event sequences is useful for stateful coordination.

### Exercise 4: Compare direct communication with a mediator

Design a small chat room with three participants.

First implement direct participant-to-participant communication.

Then introduce a mediator that routes messages.

Compare:

- Dependency count.
- Component responsibilities.
- Ease of adding participants.
- Testing complexity.
- Message ordering.

Explain when a central coordinator improves the design and when it could become a bottleneck.

### Exercise 5: Separate domain validation from UI coordination

Move the registration validation rules into a separate validation component.

The mediator should use the validation result to update the dialog.

Explain:

- Why validation should not depend on the UI.
- Which component owns the validation policy.
- Which component owns the button state.
- How the validation component can be tested independently.

### Exercise 6: Mediator versus Observer

Design a system in which a user profile changes.

Several components need to react:

- An email notification service.
- An analytics service.
- A search indexing service.

Decide whether Observer-style notifications or a Mediator is more appropriate.

Explain whether the system could reasonably use both.

### Exercise 7: Test event ordering

Create a series of events that produces different outcomes depending on their order.

Write tests that demonstrate the expected behaviour.

Then consider how a queued message-passing implementation would preserve or change those semantics.

### Exercise 8: Identify the god object

Imagine a mediator that handles:

- Form validation.
- Database access.
- Authentication.
- Email sending.
- Application navigation.
- Logging.
- Payment processing.

Identify which responsibilities should move into other components.

Explain how to preserve the coordination role without turning the mediator into the application's central dependency.

### Exercise 9: Design a message-based mediator

Design a coordinator that receives events through a channel.

You do not need to build a complete concurrent application.

Explain:

- What messages are sent.
- Who owns the receiver.
- How the coordinator processes messages.
- What happens if the queue becomes full.
- How shutdown is handled.

Consider how this differs from the synchronous mediator in the chapter.

---

## Chapter summary

The Mediator pattern centralizes the collaboration rules between a group of components.

Instead of every component maintaining direct references to its peers, components communicate through a coordinator. The mediator interprets events, manages interaction state, and determines how the group should respond.

Rust provides natural tools for implementing this pattern:

- Structs represent the mediator and participating components.
- Enums represent typed events and commands.
- Ownership allows a coordinator to manage related component state without unnecessary shared mutability.
- Traits can define replaceable mediator interfaces when polymorphism is genuinely useful.
- Channels and message passing can extend the idea to concurrent systems.

The Mediator pattern is related to Observer and event-driven architecture, but their purposes differ. Observer distributes notifications, an event bus routes messages, and a mediator coordinates interactions.

The most important design constraint is avoiding a god object. A mediator should own a well-defined collaboration boundary, not every responsibility that happens to participate in a workflow.

**The central principle is that components should not need to understand one another's internal behaviour when a clearly defined coordinator can own their collaboration.**

---

## Further reading

- *Design Patterns: Elements of Reusable Object-Oriented Software* — Mediator, Gang of Four.
- [The Rust Book: Defining an Enum](https://doc.rust-lang.org/book/ch06-01-defining-an-enum.html)
- [The Rust Book: Method Syntax](https://doc.rust-lang.org/book/ch05-03-method-syntax.html)
- [The Rust Book: Shared-State Concurrency](https://doc.rust-lang.org/book/ch16-03-shared-state.html)
- [The Rust Standard Library: `std::sync::mpsc`](https://doc.rust-lang.org/std/sync/mpsc/index.html)