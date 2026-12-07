# Chapter 70

# Case Study: Job Scheduler

## Learning objectives
- model scheduled, running, retrying, and complete states;
- queue commands and responses;
- implement cancellation and bounded concurrency;
- persist or reconstruct in-flight jobs;
- test retry and ordering.

## Job model

```rust
#[derive(Debug, Clone)]
enum JobState { Scheduled, Running, Retrying(u32), Complete, Canceled }

#[derive(Debug)]
struct Job { id: u64, state: JobState }

fn start(job: &mut Job) -> Result<(), &'static str> { match job.state { JobState::Scheduled => { job.state = JobState::Running; Ok(()) }, _ => Err("not scheduled") } }
```

## Scheduler

A priority queue selects work. An actor or worker pool owns running state. Commands carry idempotency keys. A bounded channel applies backpressure.

## Lifecycle

Persist state before dispatch, increment attempts, handle cancellation, and ensure repeated dispatch does not duplicate external effects.

## Tests

Test retry budget, cancellation, crash recovery, duplicate dispatch, priority, and bounded worker capacity.

## Summary

The scheduler combines Command, State, actor, repository, cancellation, and backpressure concepts. It is an orchestration service rather than a generic queue wrapper.
