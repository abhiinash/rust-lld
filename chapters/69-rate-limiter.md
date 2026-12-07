# Chapter 69

# Case Study: Rate Limiter

## Project Overview

Design a rate limiter that controls how frequently clients can access a service.

The system should enforce configurable request limits over defined time windows, maintain separate usage information for different clients, and reject requests that exceed their permitted limits.

Start with an in-memory implementation. Distributed rate limiting can be explored as an extension.

## Requirements

The system must support the following operations:

1. **Request evaluation:** Determine whether an incoming request is allowed.
2. **Policy configuration:** Define request limits and the duration of their associated time windows.
3. **Client tracking:** Maintain independent usage information for different clients.
4. **Window management:** Reset or update usage counters when a new time window begins.
5. **Request forwarding:** Allow permitted requests to reach the underlying service and reject requests that exceed their limits.
6. **Limit inspection:** Provide information about current usage and remaining request capacity.

## Domain Rules and Constraints

The following rules must be enforced:

- A client must not exceed its configured request limit within a time window.
- Different clients must have independent usage counters.
- A rejected request must not consume additional request capacity.
- Window expiration must be handled consistently.
- Concurrent requests must not bypass the configured limit through unsynchronized counter updates.
- Time calculations must behave predictably when the clock changes.
- Rate-limit policies must be configurable independently of request forwarding.
- The system must define how unknown clients and missing policy configurations are handled.

The initial implementation should use a fixed-window policy. Other rate-limiting algorithms can be introduced later.

## Features

### 1. Rate-Limit Policies

Support a configurable fixed-window policy containing:

- maximum permitted requests;
- current request count;
- window start or expiration information.

A request is allowed while the client remains within the configured limit.

Consider how the system handles the transition between consecutive windows.

### 2. Per-Client State

Maintain separate rate-limit state for each client.

The initial implementation may use an in-memory keyed collection. Client identification and state cleanup should be considered when the number of clients grows.

### 3. Request Interception

The rate limiter should check a request before forwarding it to the underlying service.

Rejected requests should not reach that service.

The rate-limiting policy should remain replaceable without changing the forwarding mechanism.

### 4. Synchronization and Time

The system must support concurrent request evaluation without allowing multiple requests to incorrectly consume the same remaining capacity.

Use a consistent time source for window calculations. Consider how wall-clock adjustments affect rate-limit behaviour and whether monotonic time is more appropriate for measuring elapsed durations.

### 5. Rejection and Backpressure

Define how the system responds when a client exceeds its limit.

The initial implementation may simply reject the request. Consider exposing useful information such as the applicable limit and when the client can make another request.

### 6. Distributed Rate Limiting

As an extension, consider running multiple service instances that share rate-limit state.

The system must account for:

- shared counters;
- atomic increment and limit-check operations;
- concurrent updates from different instances;
- network failures;
- duplicate requests;
- consistency between distributed instances.

A shared store alone does not guarantee correct rate limiting. The check-and-increment operation must have appropriate atomic semantics.

## Suggested Completion Checklist

- [ ] Define configurable rate-limit policies.
- [ ] Implement a fixed-window policy.
- [ ] Maintain independent state for each client.
- [ ] Reset or advance expired windows correctly.
- [ ] Intercept requests before forwarding them.
- [ ] Reject requests that exceed their limits.
- [ ] Synchronize concurrent counter updates.
- [ ] Use a consistent time source.
- [ ] Handle unknown clients and missing configurations.
- [ ] Define the response for rejected requests.
- [ ] Consider state cleanup for inactive clients.
- [ ] Document the guarantees and limitations of distributed operation, if implemented.

## Testing Scenarios

At minimum, verify the following:

1. Requests are allowed until the configured limit is reached.
2. Requests beyond the limit are rejected.
3. A new time window restores the permitted request capacity.
4. Different clients have independent counters.
5. Clock changes do not produce unexpected window behaviour.
6. Concurrent requests cannot exceed the configured limit.
7. Rejected requests do not consume additional capacity.
8. Missing client or policy information follows the defined behaviour.
9. Distributed duplicate requests do not incorrectly consume capacity when distributed support is implemented.

## Hints and Further Reading

The following chapters cover concepts relevant to this project:

- **Chapter 25 — Strategy Pattern:** Useful for interchangeable rate-limiting algorithms.
- **Chapter 26 — Proxy Pattern:** Directly relevant to checking requests before forwarding them.
- **Chapter 46 — Shared Ownership and Interior Mutability:** Useful for managing shared client state.
- **Chapter 55 — Send, Sync, and Concurrency-Aware Components:** Relevant to concurrent request evaluation.
- **Chapter 56 — Atomic Operations and Synchronization Trade-offs:** Directly relevant to synchronized counters and atomic updates.
- **Chapter 59 — Backpressure and Bounded Communication:** Useful for understanding overload and request rejection.

These references are guides, not a required implementation structure.

## Possible Extensions

Once the initial system works, consider adding:

- sliding-window rate limiting;
- token-bucket and leaky-bucket policies;
- different limits for different API endpoints;
- per-user and per-IP limits;
- configurable burst capacity;
- dynamic policy updates;
- distributed shared state;
- persistent rate-limit information;
- rate-limit metrics and monitoring;
- client-specific quotas and priority levels.

## Project Review

Before considering the project complete, review the following:

- Can concurrent requests bypass the configured limit?
- Are clients isolated from one another?
- Is window expiration calculated consistently?
- Can the rate-limiting algorithm be replaced independently of request forwarding?
- Does the system behave predictably when time changes?
- Can inactive client state grow without bounds?
- Are distributed guarantees supported by actual atomic coordination rather than assumptions?

## Summary

This project focuses on request control through configurable policies, client-specific state, and synchronized counters.

The central challenge is enforcing limits correctly under concurrency and across time windows. Distributed rate limiting introduces an additional challenge: coordinating shared state across independent service instances without overstating the guarantees provided.