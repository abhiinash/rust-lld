# Chapter 72

# Case Study: Cache and Message Broker

## Project Overview

Design two independent infrastructure components:

1. An in-memory cache that stores values for reuse, manages expiration, and controls eviction.
2. A message broker that manages topics, subscribers, and bounded message delivery.

Both components involve shared state and resource lifecycle management, but their responsibilities and guarantees are different.

The cache is concerned with value availability and freshness. The broker is concerned with message delivery, communication, and overload management.

---

# Part A — In-Memory Cache

## Requirements

The cache must support:

1. **Insertion:** Store a value under a key.
2. **Retrieval:** Retrieve a stored value using its key.
3. **Expiration:** Make entries unavailable after their configured lifetime.
4. **Eviction:** Remove entries when the cache reaches its capacity.
5. **Removal:** Allow entries to be explicitly removed.
6. **Concurrency:** Support concurrent reads and writes without corrupting internal state.

## Domain Rules and Constraints

- Keys must uniquely identify entries within the cache.
- A missing key must produce a cache miss.
- An expired entry must not be returned as a valid value.
- Expiration and eviction are different: expiration is based on time, while eviction is based on a replacement policy or resource constraint.
- The cache must enforce its configured capacity.
- Concurrent operations must not leave the cache in an inconsistent state.
- A cache miss must remain distinguishable from a stale or expired value when the API exposes that distinction.
- The cache must define what happens when an entry is inserted while the cache is at capacity.

## Features

### 1. Basic Storage

Support inserting, retrieving, and removing key-value pairs.

The initial implementation may use an in-memory key-value collection.

### 2. Expiration

Allow entries to expire after a configured duration.

Define when expiration is evaluated and whether expired entries are removed immediately or cleaned up later.

### 3. Eviction

Implement a capacity limit and an eviction policy.

Possible policies include:

- Least Recently Used (LRU)
- First In, First Out (FIFO)
- Least Frequently Used (LFU)

Start with one policy and make its behaviour predictable.

### 4. Concurrent Access

Support concurrent retrieval and insertion.

Ensure that synchronization protects the cache's state and that operations do not expose partially updated entries.

### 5. Cache Status

Provide enough information to inspect cache behaviour, such as:

- current entry count;
- configured capacity;
- cache hits and misses;
- expired entries;
- evictions.

## Testing Scenarios

1. Retrieve a value after inserting it.
2. Retrieve a missing key.
3. Remove an existing and a missing key.
4. Verify that expired entries are not returned.
5. Verify that expired entries can be cleaned up.
6. Fill the cache to capacity and trigger eviction.
7. Verify the selected eviction policy.
8. Perform concurrent reads and writes.
9. Verify that the cache never exceeds its capacity.
10. Verify hit, miss, expiration, and eviction statistics.

---

# Part B — Message Broker

## Requirements

The broker must support:

1. **Topic management:** Create and manage message topics.
2. **Publishing:** Allow producers to publish messages to topics.
3. **Subscription:** Allow consumers to subscribe to topics.
4. **Delivery:** Deliver published messages to the appropriate subscribers.
5. **Bounded queues:** Enforce a configurable limit on queued messages.
6. **Overload handling:** Define what happens when a queue reaches capacity.
7. **Unsubscription:** Allow subscribers to leave a topic.
8. **Shutdown:** Define how pending messages and subscribers are handled when the broker stops.

## Domain Rules and Constraints

- A message must be associated with a valid topic.
- A subscriber must receive messages only from topics to which it is subscribed.
- Duplicate subscriptions must follow a clearly defined policy.
- Queue capacity must be enforced.
- Publishing to a saturated queue must follow the configured overload policy.
- Unsubscribed consumers must not receive future deliveries.
- The broker must define what happens to messages already queued when a subscriber disconnects.
- Delivery guarantees must be explicit.
- An in-memory message must not be presented as durably stored.
- Shutdown must account for pending messages and active subscribers.

## Features

### 1. Topics and Subscribers

Allow multiple topics and subscribers.

Support subscribing, publishing, and unsubscribing while maintaining consistent subscription state.

### 2. Message Publishing

Allow producers to publish messages to a topic.

Define whether publishing succeeds immediately, waits for capacity, or returns an error when the destination queue is full.

### 3. Bounded Delivery

Use bounded queues to prevent unlimited message accumulation.

Possible overload policies include:

- waiting until capacity becomes available;
- rejecting new messages;
- dropping messages according to a defined policy.

The broker should make its chosen policy observable to callers.

### 4. Delivery Guarantees

Distinguish between different delivery guarantees.

For example:

- **At-most-once:** A message is delivered zero or one time.
- **At-least-once:** A message may be delivered more than once, so consumers may need idempotent processing.
- **Exactly-once effects:** Requires careful coordination beyond simply delivering a message once; do not assume that an in-memory queue alone provides this guarantee.

The initial implementation may be entirely in-memory, but its API must not imply persistence or delivery guarantees it cannot provide.

### 5. Lifecycle Management

Define how the broker handles:

- subscriber disconnection;
- subscriber cancellation;
- pending messages;
- queue saturation;
- broker shutdown;
- cleanup of topic and subscriber state.

## Testing Scenarios

1. Publish a message to a topic.
2. Receive a message through a valid subscription.
3. Verify that subscribers receive only messages from their topics.
4. Subscribe the same consumer more than once.
5. Unsubscribe and verify that future messages are not delivered.
6. Fill a bounded queue and verify overload behaviour.
7. Verify the selected delivery guarantee.
8. Disconnect a subscriber while messages are pending.
9. Verify concurrent publishing and subscription changes.
10. Shut down the broker with pending messages.
11. Verify that shutdown does not silently claim undelivered messages were delivered.

---

# Suggested Completion Checklist

## Cache

- [ ] Implement key-value insertion and retrieval.
- [ ] Support removal.
- [ ] Implement expiration.
- [ ] Enforce a capacity limit.
- [ ] Implement at least one eviction policy.
- [ ] Support concurrent access.
- [ ] Distinguish cache misses from expired entries where appropriate.
- [ ] Expose basic cache statistics.

## Message Broker

- [ ] Implement topic management.
- [ ] Support publishing and subscriptions.
- [ ] Support unsubscription.
- [ ] Use bounded message queues.
- [ ] Define overload behaviour.
- [ ] Define delivery guarantees.
- [ ] Handle subscriber disconnection.
- [ ] Define shutdown behaviour.

## Hints and Further Reading

The following chapters provide useful background:

- **Chapter 26 — Proxy Pattern:** Relevant to exposing controlled access to cached resources.
- **Chapter 33 — Message Passing and the Actor Model:** Useful for understanding broker coordination and message ownership.
- **Chapter 46 — Shared Ownership and Interior Mutability:** Relevant to managing shared cache and broker state.
- **Chapter 50 — Newtypes and Domain-Specific Types:** Useful for distinguishing keys, topic identifiers, and message identifiers.
- **Chapter 56 — Atomic Operations and Synchronization Trade-offs:** Relevant to concurrent state management.
- **Chapter 58 — Cancellation and Resource Lifecycle:** Useful for subscriber disconnection and shutdown.
- **Chapter 59 — Backpressure and Bounded Communication:** Directly relevant to queue capacity and overload behaviour.

## Possible Extensions

### Cache

- Distributed caching.
- Write-through and write-back policies.
- Cache invalidation through events.
- Multiple eviction policies.
- Cache persistence.
- Per-entry expiration configuration.
- Concurrent eviction strategies.

### Message Broker

- Durable message storage.
- Message acknowledgements.
- Retry and dead-letter queues.
- Message ordering.
- Consumer groups.
- Topic partitions.
- Multiple delivery strategies.
- Broker metrics and monitoring.

## Project Review

Review the two components independently.

**For the cache:**
- Can stale values accidentally be returned?
- Does eviction behave predictably?
- Can concurrent operations corrupt state?
- Are capacity and expiration enforced?

**For the broker:**
- Are message delivery guarantees clearly defined?
- Can a queue grow beyond its configured capacity?
- What happens when a subscriber disconnects?
- Can publishing fail or block under overload?
- Does shutdown account for pending messages?

## Summary

The cache and message broker demonstrate two important infrastructure design problems.

The cache combines controlled access, shared state, expiration, and eviction. The message broker combines message passing, bounded communication, subscription management, and lifecycle guarantees.

Both require explicit contracts. A cache must communicate whether a value is available and fresh; a broker must communicate what publishing and delivery actually guarantee.

Treat them as separate components with separate responsibilities and clearly defined behaviour.