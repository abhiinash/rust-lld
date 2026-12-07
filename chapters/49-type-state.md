# Chapter 49

# The Type-State Pattern

## Learning objectives

By the end of this chapter, you should be able to:

- encode lifecycle states in Rust types;
- prevent invalid method calls at compile time;
- understand how `PhantomData` represents a type-level relationship;
- consume values during state transitions;
- distinguish compile-time state from runtime state;
- combine type-state with runtime validation and error handling;
- recognize when a type-state API becomes unnecessarily complicated;
- manage the complexity and visibility of state types in public APIs.

## 1. The problem: objects have lifecycles

Many components do not behave identically throughout their lifetime.

Consider a network connection.

A connection may move through several phases:

```text
Created
   |
   v
Closed
   |
   v
Open
   |
   v
Authenticated
   |
   v
Ready
   |
   v
Shutdown
```

The operations available to a connection depend on its current state.

For example:

- a closed connection cannot send data;
- an open connection may send data but may not be authorized for restricted operations;
- an authenticated connection can access protected functionality;
- a shut-down connection should not accept new work.

A straightforward implementation might store the current state in an enum:

```rust
enum ConnectionState {
    Closed,
    Open,
    Authenticated,
}
```

The connection then checks its state before every operation.

```rust
struct Connection {
    state: ConnectionState,
}

impl Connection {
    fn send(&self, payload: &str) -> Result<(), String> {
        match self.state {
            ConnectionState::Closed => {
                Err(String::from("Connection is closed"))
            }
            ConnectionState::Open |
            ConnectionState::Authenticated => {
                println!("{payload}");
                Ok(())
            }
        }
    }
}
```

This is a valid design.

However, it introduces a particular responsibility: every operation must verify whether the current state permits it.

As the number of operations and states increases, these checks can become repetitive.

It is also possible to accidentally forget a state check when adding a new method.

The type-state pattern addresses this problem by representing lifecycle states through different types.

Instead of asking an object what state it is in at runtime, the compiler can determine which operations are available from its type.

## 2. What is the type-state pattern?

The type-state pattern encodes the state of a component in its type.

Instead of one connection type with a runtime state field, we can represent different states as different instantiations of a generic type.

Conceptually:

```rust
Connection<Closed>
Connection<Open>
Connection<Authenticated>
```

These are distinct types.

The compiler can therefore expose different methods for each state.

For example:

- `Connection<Closed>` can be opened.
- `Connection<Open>` can send ordinary data.
- `Connection<Authenticated>` can perform authenticated operations.

The important idea is that the type itself carries information about the component's lifecycle phase.

This allows invalid operations to become compile-time errors.

## 3. The connection that cannot be used unopened

Let's implement a simplified connection.

```rust
use std::marker::PhantomData;

struct Closed;
struct Open;

struct Connection<S> {
    state: PhantomData<S>,
}

impl Connection<Closed> {
    fn open(self) -> Connection<Open> {
        Connection {
            state: PhantomData,
        }
    }
}

impl Connection<Open> {
    fn send(&self, payload: &str) {
        println!("{payload}");
    }
}

fn main() {
    let connection = Connection::<Closed> {
        state: PhantomData,
    };

    let connection = connection.open();

    connection.send("hello");
}
```

Let's examine what happens.

### Step 1: Define the state types

```rust
struct Closed;
struct Open;
```

These are marker types.

They have no fields and therefore occupy no storage as ordinary values.

Their purpose is to identify distinct states at the type level.

`Closed` and `Open` are not runtime state values stored inside the connection. They are types used to distinguish different connection types.

### Step 2: Make the connection generic

```rust
struct Connection<S> {
    state: PhantomData<S>,
}
```

The generic parameter `S` identifies the connection's state.

For example:

```rust
Connection<Closed>
Connection<Open>
```

These are different types even though they use the same generic structure.

### Step 3: Implement operations for specific states

```rust
impl Connection<Closed> {
    fn open(self) -> Connection<Open> {
        Connection {
            state: PhantomData,
        }
    }
}
```

The `open` method exists only on `Connection<Closed>`.

It consumes the existing connection and returns a new connection whose state type is `Open`.

Now consider:

```rust
impl Connection<Open> {
    fn send(&self, payload: &str) {
        println!("{payload}");
    }
}
```

The `send` method exists only on `Connection<Open>`.

The compiler will not allow this:

```rust,compile_fail
let connection = Connection::<Closed> {
    state: PhantomData,
};

connection.send("hello");
```

The method does not exist for `Connection<Closed>`.

This is the central benefit of type-state:

**The API exposes only the operations valid for the current type-level state.**

## 4. Why does the transition consume `self`?

Notice the method signature:

```rust
fn open(self) -> Connection<Open>
```

It consumes the original connection.

This is intentional.

After the transition, the caller owns a `Connection<Open>` rather than a `Connection<Closed>`.

The old closed connection is no longer available through that binding.

Consider:

```rust
let closed = Connection::<Closed> {
    state: PhantomData,
};

let opened = closed.open();
```

The ownership of the connection moves into `open`.

The method returns a value with a different type.

This is a natural combination of two Rust features:

1. Ownership transfer ensures the previous state value is consumed.
2. The type system represents the new lifecycle state.

The transition is not merely changing a field from `Closed` to `Open`.

It changes the type of the value being returned.

### Why not use `&mut self`?

A mutable method could modify a runtime state field:

```rust
fn open(&mut self) {
    // Change runtime state.
}
```

But that does not change the static type of the connection.

It remains `Connection<Closed>` according to the compiler, even if a field now says that it is open.

Consuming `self` and returning another type makes the state transition visible in the type system.

This is particularly useful when the new state enables a different set of operations.

## 5. Understanding `PhantomData`

The standard library provides:

```rust
std::marker::PhantomData
```

It is a zero-sized marker type used to express a relationship with another type even when no actual value of that type is stored.

In our example:

```rust
struct Connection<S> {
    state: PhantomData<S>,
}
```

The connection does not need to store an actual `Closed` or `Open` value.

It only needs to communicate to the compiler that its type depends on `S`.

This allows the compiler to distinguish:

```rust
Connection<Closed>
Connection<Open>
```

without requiring a runtime state field.

### Is `PhantomData` a runtime state variable?

No.

It does not store the connection's current operational state.

It is a type-level marker.

In a real connection implementation, the actual socket or resource would be stored separately.

For example, a more realistic structural outline could look like:

```rust
use std::marker::PhantomData;
use std::net::TcpStream;

struct Closed;
struct Open;

struct Connection<S> {
    stream: TcpStream,
    state: PhantomData<S>,
}
```

The `TcpStream` represents the actual resource.

The marker distinguishes which operations are available through the API.

This is an architectural distinction worth remembering:

- the resource is real runtime data;
- the state marker is compile-time type information.

`PhantomData` also participates in Rust's type-system rules concerning variance, ownership relationships, drop checking, and automatic trait implementations. Its exact semantics depend on the type it represents and how it is used.

For now, its essential role in type-state is to connect a generic type to a marker type without storing an ordinary runtime value.

Chapter 51 examines phantom types more deeply.

## 6. Multiple lifecycle states

A connection may have more than two states.

Let's extend the example.

```rust
use std::marker::PhantomData;

struct Closed;
struct Open;
struct Authenticated;

struct Connection<S> {
    state: PhantomData<S>,
}

impl Connection<Closed> {
    fn open(self) -> Connection<Open> {
        Connection {
            state: PhantomData,
        }
    }
}

impl Connection<Open> {
    fn authenticate(self) -> Connection<Authenticated> {
        Connection {
            state: PhantomData,
        }
    }

    fn send(&self, payload: &str) {
        println!("Sending: {payload}");
    }
}

impl Connection<Authenticated> {
    fn send(&self, payload: &str) {
        println!("Authenticated send: {payload}");
    }

    fn access_private_data(&self) {
        println!("Accessing protected data");
    }
}
```

The lifecycle now looks like:

```text
Connection<Closed>
        |
        | open()
        v
Connection<Open>
        |
        | authenticate()
        v
Connection<Authenticated>
```

The API can distinguish ordinary operations from authenticated operations.

For example:

```rust,compile_fail
let connection = Connection::<Open> {
    state: PhantomData,
};

connection.access_private_data();
```

This does not compile because the method is only available on `Connection<Authenticated>`.

The compiler can enforce the intended protocol without a runtime check inside `access_private_data`.

### A design consideration

In this simplified example, authentication always succeeds.

A real authentication operation can fail.

The type-state pattern does not eliminate runtime failure.

It changes how successful lifecycle states are represented.

A real API might return:

```rust
Result<Connection<Authenticated>, AuthenticationError>
```

The transition would only produce the authenticated connection after successful authentication.

The caller must still handle the possibility that the operation fails.

This is an important distinction:

**Type-state can guarantee which operations are available after a successful transition. It cannot guarantee that the external operation itself will succeed.**

## 7. Type-state and runtime state are different tools

Type-state is powerful, but it is not a replacement for every runtime state machine.

Consider an application that receives connection status from a remote server.

The status might be:

```text
Connecting
Connected
Disconnected
Reconnecting
Failed
```

These states can change in response to external events.

The application may need to:

- deserialize a status received over a network;
- read a state from a configuration file;
- display the current state in a user interface;
- update state in response to unpredictable events;
- handle a state graph determined by external input.

A compile-time type cannot represent an arbitrary state received from a file or network packet before that data has been interpreted.

A runtime representation is appropriate.

### Runtime state

```rust
enum ConnectionState {
    Closed,
    Open,
    Authenticated,
}
```

The state is a value.

It can change during execution and can be selected based on runtime input.

### Type-state

```rust
Connection<Closed>
Connection<Open>
Connection<Authenticated>
```

The state is part of the type.

The compiler knows which state a particular value represents.

### Comparison

| Concern | Runtime state | Type-state |
|---|---|---|
| State representation | Runtime value | Type parameter |
| State selection | During execution | Through typed construction and transitions |
| Invalid operations | Usually checked at runtime | Can be rejected at compile time |
| External or serialized states | Natural fit | Requires parsing and conversion |
| Dynamic state graphs | Flexible | Can become complicated |
| API complexity | Often simpler | More types and transition methods |
| Runtime state inspection | Direct | Usually requires a separate representation |

Neither approach is universally superior.

The choice depends on whether the lifecycle is known and constrained enough to benefit from compile-time enforcement.

## 8. External state: parse first, then use type-state

External input is not automatically trustworthy or valid.

Suppose a configuration file contains:

```text
state = open
```

The application reads this as a string.

At this point, the value is simply external data.

We cannot assume that it represents a valid state.

The input could instead be:

```text
state = something_unknown
```

The correct approach is to parse and validate external data first.

The original chapter uses this simplified example:

```rust
fn parse_state(raw: &str) -> Option<bool> {
    match raw {
        "open" => Some(true),
        _ => None,
    }
}
```

A real application would likely use an enum or a richer parsing result.

For example:

```rust
enum ParsedConnectionState {
    Closed,
    Open,
    Authenticated,
}
```

After parsing, the application can decide how to construct the appropriate typed component.

Conceptually:

```text
External input
      |
      v
Parse and validate
      |
      v
Known application state
      |
      v
Construct appropriate typed value
      |
      v
Use type-state API
```

This combines both approaches.

Runtime state handles unknown external information.

Type-state handles known internal protocols after the input has been validated.

This is often the most practical design.

## 9. Type-state for resource lifecycles

Connections are only one example.

The pattern is useful whenever a resource follows a predictable lifecycle.

### 9.1 File lifecycle

A file abstraction might distinguish:

```text
File<Closed>
     |
     | open()
     v
File<Open>
     |
     | close()
     v
File<Closed>
```

Operations such as reading and writing can be exposed only for `File<Open>`.

This prevents the caller from invoking those operations through a closed-file type.

### 9.2 Authentication lifecycle

An API client might distinguish:

```text
Client<Unauthenticated>
          |
          | authenticate()
          v
Client<Authenticated>
```

Methods requiring authorization can exist only on the authenticated client.

### 9.3 Transaction lifecycle

A transaction might follow:

```text
Transaction<Active>
       |
       +------ commit() ------> Transaction<Committed>
       |
       +------ rollback() ----> Transaction<RolledBack>
```

Operations that modify the transaction can be restricted to the active state.

The committed and rolled-back states can expose different methods.

### 9.4 Builder lifecycle

A builder may require certain fields before construction.

For example:

```text
Builder<MissingHost>
        |
        | host(...)
        v
Builder<HasHost>
        |
        | build()
        v
Client
```

The builder can prevent construction until required information is present.

This is closely related to the compile-time-validated builder APIs in Chapter 52.

## 10. Handling transitions that can fail

A common misunderstanding is that type-state makes every transition infallible.

It does not.

Consider opening a real network connection.

The operation can fail because:

- the server is unavailable;
- DNS resolution fails;
- the connection times out;
- the operating system refuses the connection.

The API should represent these failures.

Conceptually:

```rust
fn open(
    self,
) -> Result<Connection<Open>, ConnectionError>
```

The return type communicates two possible outcomes:

- successful transition to `Connection<Open>`;
- an error explaining why the transition failed.

The type-state guarantee applies to the successful result.

The compiler cannot guarantee that a remote server will accept the connection.

### What happens to the original state on failure?

Because the method consumes `self`, the original closed connection is consumed as part of the attempt.

That may be appropriate when the attempt permanently consumes the resource or the original value no longer makes sense.

However, some APIs may need to preserve the original state if a transition fails.

One possible design is to return the original value along with the error:

```rust
Result<Connection<Open>, (Connection<Closed>, ConnectionError)>
```

This communicates that a failed attempt leaves the caller with the original closed connection.

Whether this is desirable depends on the resource and the operation.

Do not choose consuming transitions mechanically. Consider what ownership and recovery should mean after failure.

## 11. The cost of type-state

Type-state moves some correctness checks from runtime to compile time.

That can make APIs safer, but it also introduces complexity.

### 11.1 More types

A system with many states may require several marker types.

For example:

```rust
Connection<Closed>
Connection<Open>
Connection<Authenticated>
Connection<Ready>
Connection<ShuttingDown>
Connection<Shutdown>
```

The number of types grows as the lifecycle becomes more complicated.

### 11.2 More transition methods

Every valid transition needs an API representation.

A state machine with many possible transitions can produce many methods and implementations.

### 11.3 Generic types become visible

Public APIs may expose state parameters:

```rust
Connection<Authenticated>
```

Callers may need to understand these types to use the library.

This can make documentation, type signatures, and error messages more complicated.

### 11.4 Branching becomes difficult

Suppose a function may return either:

```rust
Connection<Open>
```

or:

```rust
Connection<Authenticated>
```

These are different types.

A function cannot simply return one or the other as the same concrete generic type without choosing another representation.

Possible solutions include:

- an enum containing the alternatives;
- a trait-object abstraction where appropriate;
- a runtime-state representation;
- redesigning the transition API.

This is a major reason type-state is less convenient for highly dynamic state graphs.

### 11.5 State explosion

Imagine a request builder with five independent boolean-like conditions:

- has an endpoint;
- has credentials;
- has a timeout;
- has a retry policy;
- has a valid payload.

If every combination becomes a distinct type, the number of possible combinations can grow rapidly.

With five independent binary conditions, there are up to:

\[
2^5 = 32
\]

possible combinations.

The API can become difficult to maintain if every combination requires explicit handling.

A better design may track only the conditions that are essential for safe construction, leaving optional settings as ordinary runtime fields.

**Type-state should model meaningful lifecycle constraints, not every possible property of an object.**

## 12. Public API design

Type-state can make a library's API expressive.

For example:

```rust
let connection = Connection::new()
    .open()?
    .authenticate(credentials)?;
```

The method chain communicates the lifecycle.

However, public type-state APIs expose their state types to users.

This has several consequences.

### State types become part of the public contract

If callers use:

```rust
Connection<Authenticated>
```

then `Authenticated` is part of the API they depend on.

Changing the state representation may affect compatibility.

### Keep marker types simple

State markers usually need no behaviour of their own.

They exist to distinguish lifecycle phases.

Avoid exposing unnecessary implementation details.

### Consider hiding construction

If callers can freely construct:

```rust
Connection::<Authenticated>::new()
```

then the intended lifecycle may be bypassed.

A library can restrict constructors and expose only valid transition methods.

For example, a private field prevents external code from constructing the generic structure directly:

```rust
struct Connection<S> {
    resource: SomeResource,
    state: PhantomData<S>,
}
```

The constructor and transition methods can then control which state values are obtainable.

The exact visibility design depends on whether the library exposes these types publicly or keeps them inside a module.

The important principle is that a type-state guarantee is only as strong as the construction paths allowed by the API.

## 13. Type-state versus the State pattern

Type-state and the State pattern solve related problems, but they are not identical.

The State pattern, explored in Chapter 27, models behaviour that changes according to an object's current state.

A typical runtime State-pattern design may use:

- a state enum;
- trait objects representing state behaviour;
- a state field that changes during execution.

Type-state instead uses different Rust types to represent lifecycle phases.

| Concern | State pattern | Type-state |
|---|---|---|
| State representation | Usually runtime object or value | Type parameter |
| Behaviour selection | Runtime | Compile time through available methods |
| State transitions | Replace or update runtime state | Consume one typed value and produce another |
| Dynamic transitions | Natural | More complicated |
| Invalid operations | Often prevented by runtime checks | Can be prevented at compile time |
| Typical use | Behaviour varies dynamically | Protocol has known valid phases |

The two approaches can also coexist.

For example, a component might use a runtime state machine for a dynamic workflow while using type-state for a smaller resource lifecycle within that workflow.

The goal is not to force the entire application into compile-time state modelling.

It is to apply compile-time guarantees where they simplify correctness.

## 14. When to use type-state

Type-state is particularly useful when:

- a component has a small, well-defined lifecycle;
- operations are valid only in particular phases;
- transitions are controlled through the API;
- invalid operation sequences should be rejected before execution;
- the lifecycle is stable enough to justify distinct types.

Examples include:

- authenticated versus unauthenticated clients;
- open versus closed resources;
- active versus committed transactions;
- validated versus unvalidated builders;
- initialized versus uninitialized components.

It is less suitable when:

- states are highly dynamic;
- external input determines arbitrary state transitions;
- the number of possible states is very large;
- runtime state inspection is central;
- the type-level representation becomes more complicated than the problem itself.

A practical decision rule:

**Use type-state when the valid sequence of operations is part of the component's contract and can be described clearly at compile time.**

## 15. Exercises

### Exercise 1 — Add closed, open, and authenticated states

Extend the connection example with three states:

- `Closed`;
- `Open`;
- `Authenticated`.

Implement transitions between them.

Ensure that only the authenticated connection can access a protected operation.

Explain how the compiler distinguishes the three connection types.

### Exercise 2 — Prevent sending without authentication

Modify the connection API so that ordinary sending is available only after authentication.

Try calling the sending method on:

```rust
Connection<Closed>
Connection<Open>
Connection<Authenticated>
```

Identify which calls compile and which do not.

Explain how the method implementations determine the available operations.

### Exercise 3 — Add a shutdown transition

Add a shutdown operation.

Consider whether the transition should consume the connection.

Determine which operations should remain available after shutdown.

Explain how the API prevents further sending.

### Exercise 4 — Compare runtime state and type-state

Implement the same connection lifecycle in two ways:

1. using a runtime enum;
2. using generic type-state.

Compare:

- API complexity;
- runtime checks;
- compiler guarantees;
- state inspection;
- handling external input;
- number of possible transitions.

Explain which approach is better for a fixed protocol and which is better for a dynamic workflow.

### Exercise 5 — Test impossible calls conceptually in a compile-fail test

Write an example that attempts to send data through a closed connection.

Explain why it should fail to compile.

Then describe how a compile-fail test can verify that the invalid operation remains unavailable.

A normal runtime unit test is not sufficient to demonstrate a compile-time restriction: the invalid program must be checked for the expected compiler failure.

## Chapter summary

The type-state pattern represents lifecycle phases through Rust types.

A generic component such as:

```rust
Connection<S>
```

can have different implementations for different state types.

Methods can be restricted to particular states, making invalid operation sequences fail during compilation.

Transitions commonly consume the old value and return a new value with a different type.

`PhantomData` allows a generic type to express a relationship with a state marker without storing an ordinary runtime state value.

Type-state is especially useful for predictable protocols, resource lifecycles, authentication flows, and validated construction.

However, it does not eliminate runtime failures or replace parsing of external input. It can also increase API complexity and become impractical when state graphs are highly dynamic.

The central principle is:

**Use types to enforce lifecycle rules when the valid sequence of operations is known and stable enough to represent at compile time.**

### Connection to the next chapter

Type-state uses types to represent lifecycle phases.

Chapter 50, *Newtypes and Domain-Specific Types*, uses a related technique for a different purpose: representing domain concepts as distinct types.

Instead of distinguishing whether a connection is open or closed, newtypes distinguish values that may share the same primitive representation but have different meanings, such as `UserId`, `OrderId`, meters, and seconds.