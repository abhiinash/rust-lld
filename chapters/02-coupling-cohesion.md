# Chapter 2

# Coupling, Cohesion, and Separation of Concerns

## Learning objectives

- classify how components depend on one another;
- distinguish data, behavioral, temporal, and representational coupling;
- evaluate cohesion through reasons for change;
- identify when a module boundary improves an architecture;
- use dependency direction and ownership to separate concerns.

## A billing system with tangled operations

A billing service has a `BillingJob` that downloads invoices, calculates discounts, writes database rows, sends email, and formats a report. It works at first. As the system grows, a unit test needs a database connection merely to test discount arithmetic. A change to an email template forces rebuilding database fixtures. A payment gateway change makes invoice formatting appear to fail even though formatting never received a gateway object.

The problem is not that the function is long. The problem is that it combines decisions that change under different pressures.

```rust
use std::collections::HashMap;

#[derive(Clone, Debug)]
struct Invoice {
    customer_id: u64,
    subtotal_cents: u64,
}

#[derive(Clone, Debug)]
struct DiscountedInvoice {
    invoice: Invoice,
    total_cents: u64,
}

fn discount(
    invoice: &Invoice,
    rules: &HashMap<u64, u64>,
) -> DiscountedInvoice {
    let percent = rules.get(&invoice.customer_id).copied().unwrap_or(0);
    let total = invoice.subtotal_cents.saturating_sub(
        invoice.subtotal_cents * percent / 100,
    );

    DiscountedInvoice {
        invoice: invoice.clone(),
        total_cents: total,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn uses_customer_discount() {
        let invoice = Invoice { customer_id: 7, subtotal_cents: 10_000 };
        let mut rules = HashMap::new();
        rules.insert(7, 15);
        let discounted = discount(&invoice, &rules);
        assert_eq!(discounted.total_cents, 8_500);
    }
}

fn main() {
    let invoice = Invoice { customer_id: 7, subtotal_cents: 10_000 };
    let mut rules = HashMap::new();
    rules.insert(7, 15);
    println!("{:?}", discount(&invoice, &rules));
}
```

Discount arithmetic is already separable. It depends on an invoice and rules, not on email or databases. The boundary is useful because those rules can be tested deterministically.

## Coupling is the cost of knowing

A component is coupled to another component when it knows or assumes something about it. A function accepting `HashMap<u64, u64>` knows a storage shape for discounts. That may be unnecessarily concrete. A domain function can accept a smaller interface:

```rust
trait DiscountLookup {
    fn percent_for(&self, customer_id: u64) -> u64;
}

struct MapDiscounts(HashMap<u64, u64>);

impl DiscountLookup for MapDiscounts {
    fn percent_for(&self, customer_id: u64) -> u64 {
        self.0.get(&customer_id).copied().unwrap_or(0)
    }
}

fn discounted_total(
    invoice: &Invoice,
    discounts: &impl DiscountLookup,
) -> Result<u64, &'static str> {
    let percent = discounts.percent_for(invoice.customer_id);
    if percent > 100 {
        return Err("discount percentage exceeds 100");
    }

    Ok(invoice.subtotal_cents - invoice.subtotal_cents * percent / 100)
}
```

This hides the hash map behind behavior. The trade-off is an extra type and method. It is justified when implementations differ or testing can benefit from a deterministic lookup.

## Kinds of coupling

| Kind | Example | Usually bad because |
|---|---|---|
| Data | Public fields expose a record layout | Storage changes become domain changes |
| Type | A component requires an unnecessarily specific concrete type | Substitute implementations become difficult |
| Behavioral | A caller must call methods in a hidden order | Ordering is easy to violate |
| Temporal | One operation depends on another already happening | Failures occur without visible cause |
| Convention | Text or numeric codes carry implicit meaning | Invalid combinations compile |

A small function can still have too much coupling. Conversely, a large module can be cohesive if every operation supports one responsibility.

## Dependency direction

A useful boundary follows the stability of change. Domain rules should not depend on an SMTP package merely because notifications use email. The notification adapter can depend on domain types instead:

```rust
#[derive(Debug, Clone, PartialEq, Eq)]
struct PaymentConfirmed {
    payment_id: u64,
    customer_id: u64,
    amount_cents: u64,
}

trait PaymentNotifier {
    fn payment_confirmed(&self, event: &PaymentConfirmed);
}

struct TerminalNotifier;

impl PaymentNotifier for TerminalNotifier {
    fn payment_confirmed(&self, event: &PaymentConfirmed) {
        println!("payment {} confirmed for {} cents", event.payment_id, event.amount_cents);
    }
}

fn confirm_payment<E: PaymentNotifier>(notifier: &E) {
    notifier.payment_confirmed(&PaymentConfirmed {
        payment_id: 42,
        customer_id: 7,
        amount_cents: 4_995,
    });
}
```

The payment workflow depends on an abstract notification role. Terminal, email, and webhook implementations can change independently.

## Separation of concerns

Separate components when they answer different questions:

- a repository answers, “Where is persisted state?”;
- a domain service answers, “Is this operation valid?”;
- a renderer answers, “How is this result presented?”;
- an adapter answers, “How does an external protocol speak to the domain?”.

This does not imply one class or one file per concern. A module can own several closely related operations. It does imply that I/O side effects and business decisions should not be hidden inside one unnamed block.

## Worked example: extraction

Before extraction:

```rust
fn process(order: &mut Invoice) -> String {
    let discount = if order.subtotal_cents > 10_000 { 10 } else { 0 };
    order.subtotal_cents -= order.subtotal_cents * discount / 100;
    println!("saved invoice {}", order.customer_id);
    format!("{}", order.subtotal_cents)
}
```

After extraction:

```rust
mod domain {
    use super::Invoice;

    pub fn apply_threshold_discount(invoice: &mut Invoice) {
        let percent = if invoice.subtotal_cents > 10_000 { 10 } else { 0 };
        invoice.subtotal_cents -= invoice.subtotal_cents * percent / 100;
    }

    pub fn render_total(invoice: &Invoice) -> String {
        invoice.subtotal_cents.to_string()
    }
}
```

The domain module still contains a display helper. If a domain representation is ever serialized for an API or terminal, that might belong outside. Extraction is useful only when the extracted units have stable independent jobs.

## Arefactor boundary checklist

Before adding a module or trait, ask:

1. Can the operations change independently?
2. Are they tested by different infrastructure?
3. Do callers need only a subset of behavior?
4. Will a type force an invalid dependency on callers?
5. Will the boundary hide volatile details rather than merely move code?

If the answers are mostly negative, extraction may create indirection without reducing change.

## Common mistakes

- Extracting a tiny helper that is used once.
- Replacing concrete dependencies with traits that have only one implementation.
- Hiding an I/O call in a domain method and calling it “abstraction.”
- Splitting by file rather than responsibility.
- Choosing stable-looking architecture before knowing the change pressures.

## Exercises

1. Identify the different concerns in an existing CSV import function.
2. Extract discount calculation from a database-backed billing function.
3. Replace a concrete `HashMap` parameter with the smallest behavior that a domain function needs.
4. Draw dependency arrows for an order, repository, renderer, and notifier. Mark which changes should not force others to change.
5. Write tests for pure calculation and adapter behavior separately.

## Chapter summary

Coupling is the knowledge one component carries about another. Cohesion is the degree to which a component's decisions support one coherent responsibility. Separation of concerns makes these decisions visible and gives independent changes independent boundaries. The goal is not minimum coupling but the right coupling at stable boundaries.
