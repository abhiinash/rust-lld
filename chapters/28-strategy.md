# Chapter 28

# Strategy: Selecting a Rule Independently

## Learning objectives

By the end of this chapter, you should be able to:

- identify interchangeable algorithms behind one operation;
- separate an operation's purpose from the rule used to perform it;
- implement strategies using traits, closures, and enums;
- select strategies during construction or at runtime;
- understand static and dynamic dispatch in strategy-based designs;
- handle configurable strategies and strategy-specific errors;
- test strategy implementations independently;
- recognise when Strategy is unnecessary or when another pattern is more appropriate.

## 1. The shipping fee with several rules

Imagine an online store that offers multiple delivery options.

A customer can select standard delivery, flat-rate delivery, or express delivery. Each option calculates its shipping fee differently.

For example:

- Standard delivery charges a base amount plus a distance-dependent fee.
- Flat-rate delivery charges a fixed amount regardless of distance.
- Express delivery charges a higher base amount and a larger distance-dependent fee.

A straightforward implementation might look like this:

```rust
struct Shipment {
    distance_km: u32,
    weight_kg: u32,
}

fn shipping_fee(
    shipment: &Shipment,
    mode: &str,
) -> u64 {
    match mode {
        "standard" => {
            500 + shipment.distance_km as u64 * 10
        }

        "flat" => 1_200,

        "express" => {
            1_000 + shipment.distance_km as u64 * 20
        }

        _ => 0,
    }
}
```

This works for a small number of delivery options, but it creates several design problems as the application grows.

**The caller is responsible for selecting and interpreting a string.**

A typo such as `"standrad"` could silently select the fallback branch.

**The fee calculation is mixed with delivery-mode selection.**

The function must know every available pricing rule.

**Adding a new pricing rule requires modifying the existing function.**

If promotional delivery, international delivery, or provider-specific pricing is introduced, the function grows.

**Testing becomes increasingly centralised.**

Every pricing rule is tested through the same large function instead of being independently represented.

The underlying operation is always the same:

> Calculate the shipping fee for a shipment.

What changes is the algorithm used to perform that operation.

This is the design pressure that leads to the Strategy pattern.

## 2. Understanding the Strategy pattern

Strategy separates an interchangeable algorithm from the operation that uses it.

Instead of embedding every possible rule inside one function, each rule is represented independently behind a common interface.

The caller selects the desired strategy and supplies it to the operation.

```text
                  Checkout
                      |
                      v
             Shipping calculation
                      |
              Selected strategy
                      |
          +-----------+-----------+
          |           |           |
          v           v           v
       Standard    FlatRate     Express
       Strategy    Strategy    Strategy
```

The important relationship is that checkout depends on the ability to calculate a fee, not on the internal details of a particular formula.

A strategy can be replaced without changing the operation that invokes it.

This gives us three principal roles:

**Context:** the component that performs the operation and uses a strategy.

**Strategy interface:** the common contract that all interchangeable algorithms implement.

**Concrete strategy:** an implementation of that contract containing a particular algorithm.

For the shipping example:

- Checkout is the context.
- The shipping strategy interface defines fee calculation.
- Standard, flat-rate, and express implementations are concrete strategies.

The pattern is particularly useful when an operation has several legitimate implementations and the application needs to choose between them.

## 3. Implementing Strategy with Rust traits

Rust traits provide a natural interface for interchangeable behaviour.

First, define the data required by the calculation:

```rust
#[derive(Clone, Copy)]
struct Shipment {
    distance_km: u32,
    weight_kg: u32,
}
```

Now define the strategy interface:

```rust
trait ShippingStrategy {
    fn fee(&self, shipment: Shipment) -> u64;
}
```

Every strategy must provide a `fee` implementation.

### 3.1 Concrete strategies

The standard strategy calculates a base amount plus a distance-dependent charge:

```rust
struct Standard;

impl ShippingStrategy for Standard {
    fn fee(&self, shipment: Shipment) -> u64 {
        500 + shipment.distance_km as u64 * 10
    }
}
```

The flat-rate strategy charges the same amount regardless of shipment distance:

```rust
struct FlatRate;

impl ShippingStrategy for FlatRate {
    fn fee(&self, _: Shipment) -> u64 {
        1_200
    }
}
```

An express strategy can implement another formula:

```rust
struct Express;

impl ShippingStrategy for Express {
    fn fee(&self, shipment: Shipment) -> u64 {
        1_000 + shipment.distance_km as u64 * 20
    }
}
```

Notice that the three implementations share the same interface but contain different algorithms.

The flat-rate implementation does not need to use the shipment parameter. The `_` indicates that the value is intentionally unused.

The original `Shipment` structure also contains `weight_kg`. These illustrative formulas do not use weight. If weight is part of the actual pricing policy, the strategies should incorporate it; otherwise, the field should be removed from the model.

### 3.2 The context

Now define the operation that uses a strategy:

```rust
fn checkout<S: ShippingStrategy>(
    shipment: Shipment,
    strategy: &S,
) -> u64 {
    strategy.fee(shipment)
}
```

Example:

```rust
fn main() {
    let shipment = Shipment {
        distance_km: 4,
        weight_kg: 2,
    };

    let standard_fee = checkout(shipment, &Standard);
    let flat_fee = checkout(shipment, &FlatRate);
    let express_fee = checkout(shipment, &Express);

    assert_eq!(standard_fee, 540);
    assert_eq!(flat_fee, 1_200);
    assert_eq!(express_fee, 1_080);
}
```

The checkout function does not contain the shipping formulas.

It only knows that the supplied strategy can calculate a fee.

This is the central benefit of Strategy: the operation remains independent of the specific algorithm.

### 3.3 Selecting the strategy outside the operation

The strategy is selected by the caller.

For example:

```rust
let strategy = Express;

let fee = checkout(shipment, &strategy);
```

The checkout operation does not need to inspect a delivery-mode string or decide which formula to execute.

This separation is important because selection and execution are different responsibilities.

A user interface might let the customer select a delivery mode. An application service might translate that selection into a concrete strategy. The checkout operation then uses the strategy without needing to know how the selection was made.

## 4. Static dispatch and dynamic dispatch

The previous implementation uses a generic function:

```rust
fn checkout<S: ShippingStrategy>(
    shipment: Shipment,
    strategy: &S,
) -> u64 {
    strategy.fee(shipment)
}
```

This uses static dispatch.

The compiler knows the concrete type of `S` at compile time. It can generate specialised code for each strategy type.

For example:

```rust
checkout(shipment, &Standard);
checkout(shipment, &FlatRate);
```

These calls can be compiled as separate specialised versions of `checkout`.

Static dispatch offers:

- compile-time type checking;
- opportunities for inlining;
- no trait-object virtual dispatch;
- straightforward ownership and borrowing.

However, it has an important limitation.

A single variable cannot freely hold different concrete strategy types merely because they implement the same trait.

For example, this does not work:

```rust
let strategy = if use_express {
    Express
} else {
    Standard
};
```

The two branches return different types.

Rust requires both branches of an `if` expression to produce the same type.

There are several ways to handle this situation.

### 4.1 Dynamic dispatch with trait objects

Trait objects allow different concrete types to be represented behind a shared interface.

```rust
fn checkout_dynamic(
    shipment: Shipment,
    strategy: &dyn ShippingStrategy,
) -> u64 {
    strategy.fee(shipment)
}
```

Now the caller can select a strategy dynamically:

```rust
let use_express = true;

let strategy: &dyn ShippingStrategy = if use_express {
    &Express
} else {
    &Standard
};

let fee = checkout_dynamic(shipment, strategy);
```

The concrete type is determined at runtime.

The call goes through a trait-object interface rather than being specialised for one known concrete type.

This is dynamic dispatch.

It provides runtime flexibility, although it introduces a level of indirection and prevents some optimisations that depend on knowing the concrete type.

### 4.2 Owned trait objects

Sometimes the context needs to own its strategy rather than borrow it.

A boxed trait object provides this:

```rust
struct Checkout {
    strategy: Box<dyn ShippingStrategy>,
}

impl Checkout {
    fn new(
        strategy: Box<dyn ShippingStrategy>,
    ) -> Self {
        Self { strategy }
    }

    fn calculate_fee(&self, shipment: Shipment) -> u64 {
        self.strategy.fee(shipment)
    }
}
```

Construction:

```rust
let checkout = Checkout::new(Box::new(Express));

let fee = checkout.calculate_fee(shipment);
```

The `Box` owns the concrete strategy on the heap while exposing it through the trait interface.

The context can now hold different concrete strategy implementations at runtime.

This is useful when the selected strategy must be stored inside a longer-lived object.

### 4.3 Choosing between static and dynamic dispatch

| Static dispatch | Dynamic dispatch |
|---|---|
| Uses generics and concrete types | Uses trait objects |
| Concrete type known at compile time | Concrete type selected at runtime |
| Can enable inlining | Uses indirect calls |
| No trait-object allocation is required | `Box` may allocate when used for ownership |
| Useful for fixed or generic composition | Useful for runtime-selected implementations |

Dynamic dispatch is not automatically slower in a way that matters to every application. The cost depends on the workload, number of calls, allocation behaviour, and optimisation opportunities.

For most business-level algorithms, clarity and flexibility are more important than the small dispatch difference.

Choose the representation that makes the design easiest to understand and maintain.

## 5. Strategy with closures

A trait is useful when strategies represent substantial behaviour or need named implementations.

But sometimes an algorithm is small enough that defining a separate struct and trait implementation adds unnecessary ceremony.

Closures can represent strategies directly.

```rust
fn fee<F>(
    shipment: Shipment,
    strategy: F,
) -> u64
where
    F: Fn(Shipment) -> u64,
{
    strategy(shipment)
}
```

Example:

```rust
fn main() {
    let shipment = Shipment {
        distance_km: 1,
        weight_kg: 1,
    };

    let calculated_fee = fee(
        shipment,
        |shipment| shipment.distance_km as u64 * 10,
    );

    assert_eq!(calculated_fee, 10);
}
```

The closure implements the callable interface expected by the function.

The function does not need to know how the calculation is implemented.

This is Strategy expressed through a function value.

### 5.1 Closures can capture configuration

Closures can also capture values from their surrounding environment.

For example:

```rust
let rate_per_km = 15_u64;
let base_fee = 600_u64;

let strategy = move |shipment: Shipment| {
    base_fee + shipment.distance_km as u64 * rate_per_km
};
```

The closure carries the configuration required by the algorithm.

This is useful when a strategy depends on a small amount of configuration but does not justify a separate struct.

The `move` keyword moves captured values into the closure.

Closures are particularly convenient for:

- small one-off rules;
- configurable calculations;
- callbacks;
- local transformations;
- generic functions that need an operation supplied by the caller.

### 5.2 The three closure traits

Rust distinguishes three important closure traits:

- `Fn`
- `FnMut`
- `FnOnce`

They describe how a closure can be called based on what it does with captured values.

**`Fn`** can be called through an immutable reference. It does not require mutable access to its captured environment.

**`FnMut`** can be called through a mutable reference. It may modify captured values.

**`FnOnce`** consumes the closure when called. It may move captured values out of its environment.

For example, a fee calculation that only reads captured configuration generally fits `Fn`.

A strategy that tracks how many times it has been called may need `FnMut`.

A strategy that consumes an owned resource during its only invocation may require `FnOnce`.

The choice matters when defining generic APIs. Requiring `Fn` when `FnMut` is sufficient can unnecessarily restrict the closures that callers can supply.

## 6. Strategy with enums

Traits and closures are not the only way to represent interchangeable algorithms.

Rust enums are particularly useful when the set of strategies is known and closed.

```rust
#[derive(Clone, Copy)]
enum ShippingMode {
    Standard,
    FlatRate,
    Express,
}
```

The calculation can be implemented using pattern matching:

```rust
impl ShippingMode {
    fn fee(&self, shipment: Shipment) -> u64 {
        match self {
            Self::Standard => {
                500 + shipment.distance_km as u64 * 10
            }

            Self::FlatRate => 1_200,

            Self::Express => {
                1_000 + shipment.distance_km as u64 * 20
            }
        }
    }
}
```

Usage:

```rust
let mode = ShippingMode::Express;
let fee = mode.fee(shipment);
```

This is a valid way to represent a strategy.

It is compact and makes the available options explicit.

### 6.1 When enums are a good choice

Enums are appropriate when:

- the available strategies are known in advance;
- the set of options is controlled by the application;
- each strategy has relatively simple behaviour;
- exhaustive matching is valuable;
- there is no need for independently supplied implementations.

For example, a command-line application might support exactly three compression modes.

An enum can represent those modes more clearly than a collection of trait objects.

### 6.2 When enums become restrictive

Suppose the application later allows external plugins to register their own pricing algorithms.

The set of possible strategies is no longer controlled entirely by the application.

An enum cannot be extended by an independent plugin without modifying the enum definition and recompiling the code that depends on it.

A trait interface is usually more suitable when new implementations need to be supplied independently.

This is a useful distinction:

- Enums represent a closed set of alternatives.
- Traits describe behaviour that multiple independent types can implement.

Neither is inherently superior. The correct choice depends on whether the set of implementations is expected to remain closed.

## 7. Configurable strategies

Real pricing algorithms often need more than a fixed formula.

Consider a distance-based delivery strategy with configurable rates.

```rust
struct DistanceBased {
    base_fee: u64,
    rate_per_km: u64,
}

impl ShippingStrategy for DistanceBased {
    fn fee(&self, shipment: Shipment) -> u64 {
        self.base_fee
            + shipment.distance_km as u64 * self.rate_per_km
    }
}
```

Construction:

```rust
let regional = DistanceBased {
    base_fee: 500,
    rate_per_km: 10,
};

let international = DistanceBased {
    base_fee: 1_500,
    rate_per_km: 30,
};
```

Both values use the same algorithm but different configuration.

This is still Strategy: the implementation defines the calculation, while its configuration determines the parameters used by that calculation.

It is important to distinguish two things:

**Algorithm variation:** the calculation itself changes.

**Configuration variation:** the same calculation uses different values.

Not every configuration option requires a separate strategy type.

For example, a distance-based strategy with a configurable rate is usually better represented by one strategy struct than by creating a new type for every possible rate.

### 7.1 Validating strategy configuration

A configurable strategy may require validation.

For example, a negative shipping rate would not make sense if the domain only supports non-negative charges.

Rust's unsigned integer types prevent negative values, but they do not prevent unreasonable or overflowing values.

A constructor can validate the configuration:

```rust
#[derive(Debug)]
enum PricingConfigError {
    RateTooHigh,
}

struct DistanceBased {
    base_fee: u64,
    rate_per_km: u64,
}

impl DistanceBased {
    fn new(
        base_fee: u64,
        rate_per_km: u64,
    ) -> Result<Self, PricingConfigError> {
        if rate_per_km > 1_000_000 {
            return Err(PricingConfigError::RateTooHigh);
        }

        Ok(Self {
            base_fee,
            rate_per_km,
        })
    }
}
```

The exact validation rule depends on the business domain.

The important point is that a strategy should not accept configuration that makes its behaviour invalid or unpredictable.

## 8. Error handling and calculation safety

The earlier examples return `u64` directly.

That is sufficient for demonstrating the pattern, but production pricing calculations need more careful error handling.

Consider this expression:

```rust
500 + shipment.distance_km as u64 * 10
```

A sufficiently large value can overflow `u64`.

For a financial calculation, silently wrapping or panicking is not a suitable pricing policy.

A more explicit interface can return a result:

```rust
#[derive(Debug)]
enum PricingError {
    CalculationOverflow,
}

trait ShippingStrategy {
    fn fee(
        &self,
        shipment: Shipment,
    ) -> Result<u64, PricingError>;
}
```

The standard strategy can use checked arithmetic:

```rust
struct Standard;

impl ShippingStrategy for Standard {
    fn fee(
        &self,
        shipment: Shipment,
    ) -> Result<u64, PricingError> {
        let distance_charge = (shipment.distance_km as u64)
            .checked_mul(10)
            .ok_or(PricingError::CalculationOverflow)?;

        500_u64
            .checked_add(distance_charge)
            .ok_or(PricingError::CalculationOverflow)
    }
}
```

The caller must now account for a failed calculation.

```rust
let fee = Standard.fee(shipment)?;
```

This is a more realistic boundary for a pricing component.

A complete financial system would also need to decide how monetary values are represented, how currency is handled, and where rounding occurs.

The Strategy pattern does not solve those domain problems by itself. It provides a clean place to implement the different pricing rules.

## 9. Selecting strategies at runtime

The caller may not know which strategy to use until runtime.

For example, a delivery mode might arrive from an API request:

```text
"standard"
"flat"
"express"
```

The external value should be validated and converted into an internal representation.

An enum is a good option when the available modes are known:

```rust
enum ShippingMode {
    Standard,
    FlatRate,
    Express,
}

impl TryFrom<&str> for ShippingMode {
    type Error = &'static str;

    fn try_from(value: &str) -> Result<Self, Self::Error> {
        match value {
            "standard" => Ok(Self::Standard),
            "flat" => Ok(Self::FlatRate),
            "express" => Ok(Self::Express),
            _ => Err("unsupported shipping mode"),
        }
    }
}
```

The application can then select the implementation:

```rust
fn calculate_fee(
    mode: ShippingMode,
    shipment: Shipment,
) -> Result<u64, PricingError> {
    match mode {
        ShippingMode::Standard => Standard.fee(shipment),
        ShippingMode::FlatRate => FlatRate.fee(shipment),
        ShippingMode::Express => Express.fee(shipment),
    }
}
```

This example keeps external input validation separate from the pricing algorithms.

It also demonstrates an important architectural distinction:

- The API boundary understands external strings.
- The application understands the selected delivery mode.
- The strategy implementation understands its own pricing formula.

The pricing algorithm does not need to parse HTTP request data or interpret user input.

## 10. Testing strategies independently

One of the strongest benefits of Strategy is that each implementation can be tested independently.

The standard calculation should not require constructing an entire checkout application.

A focused test can verify its formula:

```rust
#[test]
fn standard_fee_uses_distance_rate() {
    let shipment = Shipment {
        distance_km: 4,
        weight_kg: 2,
    };

    let fee = Standard.fee(shipment);

    assert_eq!(fee, 540);
}
```

The flat-rate strategy can be tested separately:

```rust
#[test]
fn flat_rate_does_not_depend_on_distance() {
    let short = Shipment {
        distance_km: 1,
        weight_kg: 2,
    };

    let long = Shipment {
        distance_km: 100,
        weight_kg: 2,
    };

    assert_eq!(FlatRate.fee(short), 1_200);
    assert_eq!(FlatRate.fee(long), 1_200);
}
```

These tests verify the behaviour of individual strategies rather than the entire checkout workflow.

### 10.1 Testing through the shared interface

The context can also be tested with a simple test strategy.

```rust
struct FreeShipping;

impl ShippingStrategy for FreeShipping {
    fn fee(&self, _: Shipment) -> u64 {
        0
    }
}
```

Now the checkout function can be tested without depending on a production pricing formula:

```rust
#[test]
fn checkout_uses_the_supplied_strategy() {
    let shipment = Shipment {
        distance_km: 50,
        weight_kg: 10,
    };

    let fee = checkout(shipment, &FreeShipping);

    assert_eq!(fee, 0);
}
```

This demonstrates the separation between the context and its strategy.

The context can use any implementation that satisfies the interface.

### 10.2 Test the strategy family

A useful testing approach is to verify each strategy against its own requirements.

For example:

| Strategy | Important tests |
|---|---|
| Standard | Base fee and distance calculation |
| Flat rate | Same fee for different distances |
| Express | Correct express rate |
| Distance-based | Configuration and overflow handling |
| Free shipping | Always returns zero |

Do not assume that all strategies should produce the same output for the same input. Their purpose is to implement different rules.

Instead, verify that each strategy obeys its own contract.

## 11. Strategy versus related patterns

Strategy is frequently confused with State because both can use traits and interchangeable implementations.

The difference lies in why an implementation is selected.

### 11.1 Strategy versus State

State changes behaviour because an object's current lifecycle state has changed.

For example:

```text
Connection is Closed
    -> sending data is rejected

Connection is Connected
    -> sending data is permitted
```

Strategy changes behaviour because the application chooses a different algorithm.

For example:

```text
Shipping fee:
    -> Standard calculation
    -> Flat-rate calculation
    -> Express calculation
```

In State, the current state governs the available behaviour.

In Strategy, the selected algorithm governs how an operation is performed.

Both can use trait objects, but the design intent is different.

### 11.2 Strategy versus Template Method

Strategy supplies an interchangeable algorithm to a context.

Template Method defines a sequence of steps and allows selected steps to vary.

For example:

- Strategy selects the shipping-fee calculation.
- Template Method defines the overall checkout sequence: validate order, calculate shipping, calculate total, and complete payment.

Strategy changes one algorithm. Template Method controls the structure of a workflow.

### 11.3 Strategy versus Factory Method

Factory Method concerns object creation.

Strategy concerns interchangeable behaviour.

A factory can create a particular strategy based on configuration:

```text
Configuration
      |
      v
Strategy factory
      |
      v
Selected strategy
      |
      v
Checkout
```

These patterns can work together, but they solve different responsibilities.

### 11.4 Strategy versus simple conditional logic

Not every conditional deserves a strategy abstraction.

A small calculation with two simple branches may be clearer as a `match`.

For example:

```rust
fn discount(is_member: bool) -> u32 {
    match is_member {
        true => 10,
        false => 0,
    }
}
```

Introducing separate strategy types here would likely add more complexity than value.

Strategy becomes useful when the algorithms represent meaningful, independently maintained rules or when the application genuinely needs to substitute implementations.

## 12. When should you use Strategy?

Strategy is particularly useful when:

- several algorithms perform the same conceptual operation;
- the caller should choose an implementation;
- algorithms change independently of the context;
- each algorithm needs separate configuration;
- implementations need independent tests;
- new implementations may be added without rewriting the context.

Typical examples include:

- Shipping and pricing calculations.
- Compression algorithms.
- Authentication mechanisms.
- Retry policies.
- Scheduling algorithms.
- Sorting or ranking policies.
- Data transformation rules.
- Payment calculation policies.

However, avoid Strategy when:

- there is only one stable implementation;
- a short `match` is easier to understand;
- the apparent variation is only a small configuration value;
- selecting an implementation adds no meaningful flexibility;
- the algorithm is permanently tied to the operation.

The goal is not to replace every conditional with a trait.

The goal is to separate algorithms when they represent genuinely interchangeable behaviour.

## 13. Common mistakes

### 13.1 Creating a strategy for every small condition

A separate type for every minor variation can create unnecessary abstractions.

Use a configuration value when the algorithm is fundamentally the same and only its parameters change.

### 13.2 Putting strategy selection inside every strategy

A strategy should implement its own algorithm.

If each implementation starts inspecting unrelated configuration to decide which other algorithm to use, the separation becomes unclear.

Keep selection in the caller, factory, or composition layer.

### 13.3 Using dynamic dispatch without needing it

Trait objects are useful for runtime-selected implementations, but they are not mandatory.

If the concrete type is known at compile time, generics may be simpler.

### 13.4 Using enums when implementations must be extensible

Enums represent a closed set of alternatives.

If external modules or plugins need to provide new implementations independently, a trait-based design is usually more appropriate.

### 13.5 Hiding important errors

A pricing strategy that returns a plain number may be too limited when calculations can fail.

Use `Result` when invalid configuration, overflow, unavailable data, or other meaningful failures need to be communicated.

### 13.6 Confusing algorithm selection with lifecycle state

A strategy is not necessarily a state.

A customer selecting express delivery does not mean the checkout object has entered a new lifecycle state. It means the application selected a different calculation rule.

Keep those concepts separate.

## 14. Exercises

### Exercise 1 — Add promotion and express strategies

Extend the shipping example with:

- A promotional strategy that offers free shipping above a specified order value.
- An express strategy with a higher base fee.
- A configurable distance-based strategy.

Keep each calculation independent.

Decide whether the promotional strategy should receive order information in addition to shipment information.

### Exercise 2 — Compare trait and closure APIs

Implement the same shipping calculation using:

1. A trait-based strategy.
2. A closure-based strategy.

Compare:

- Amount of code.
- Configuration handling.
- Reusability.
- Testing.
- Ability to represent stateful algorithms.
- Clarity of the public API.

Explain which approach is more appropriate for a small one-off calculation and which is more appropriate for a reusable pricing component.

### Exercise 3 — Define an invalid-strategy result

Imagine that a delivery mode comes from an external API request.

Implement validation so that an unsupported mode returns an error rather than silently selecting a default.

Keep external input parsing separate from the pricing algorithm.

### Exercise 4 — Test each strategy independently

Write tests for every shipping strategy.

Verify:

- Correct base fee.
- Correct distance-dependent calculation.
- Flat-rate behaviour.
- Configuration validation.
- Overflow handling where applicable.

### Exercise 5 — Explain when a match is simpler

Consider a function with only two small variations:

```rust
fn tax_rate(is_resident: bool) -> u32 {
    if is_resident {
        10
    } else {
        20
    }
}
```

Would introducing a Strategy trait improve this design?

Explain when a conditional is clearer and when the number or complexity of algorithms justifies a strategy abstraction.

## Chapter summary

Strategy separates interchangeable algorithms from the operation that uses them.

Rust offers several ways to represent strategies:

- Traits provide explicit interfaces for independent implementations.
- Generic functions use static dispatch when concrete types are known at compile time.
- Trait objects provide dynamic dispatch when implementations need to be selected at runtime.
- Closures represent lightweight algorithms and can capture configuration.
- Enums represent a closed set of known alternatives.

A good strategy design keeps algorithm selection separate from algorithm execution. It also makes each implementation independently testable and gives the application room to add or replace rules without rewriting the context.

Strategy is not a reason to eliminate every conditional. A small `match` can be the clearest design. Introduce the pattern when interchangeable algorithms represent meaningful, independently maintained behaviour.

**The central principle is to keep the operation stable while allowing the rule that performs it to change independently.**