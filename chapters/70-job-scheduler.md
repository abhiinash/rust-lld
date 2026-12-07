# Chapter 70

# Case Study: Job Scheduler

## Project Overview

Design a job scheduler that accepts tasks, determines when they should execute, and manages their execution across a bounded number of workers.

The scheduler should support delayed jobs, priorities, retries, cancellation, and recovery after unexpected shutdowns.

The goal is to manage the complete lifecycle of scheduled work rather than simply place tasks into a queue.

## Requirements

The scheduler must support the following operations:

1. **Job submission:** Accept jobs with unique identifiers and execution instructions.
2. **Scheduling:** Allow jobs to be scheduled for immediate or future execution.
3. **Priority management:** Select eligible jobs according to their configured priority.
4. **Job execution:** Dispatch eligible jobs to available workers.
5. **Retry handling:** Retry failed jobs according to a configurable retry policy.
6. **Cancellation:** Allow eligible jobs to be canceled before or during execution.
7. **Status tracking:** Track the lifecycle and execution history of each job.
8. **Recovery:** Restore unfinished jobs after an application restart.

## Domain Rules and Constraints

The following rules must be enforced:

- Every job must have a unique identifier.
- A job must not execute before its scheduled time.
- A job must not execute concurrently more than once unless parallel execution is explicitly supported.
- Only eligible jobs can transition to the running state.
- A completed or canceled job must not return to normal execution.
- Failed jobs must respect their configured retry limits.
- Repeated dispatch requests must not unintentionally duplicate job effects.
- Cancellation must have a defined outcome when a job is already running.
- Worker concurrency must remain within the configured capacity.
- Job state must remain recoverable after an unexpected shutdown.

## Features

### 1. Job Model and Lifecycle

Each job should contain enough information to identify and execute it, including:

- job identifier;
- execution payload or command;
- scheduled execution time;
- priority;
- current state;
- attempt count;
- retry configuration;
- relevant timestamps.

Support lifecycle states such as:

- **Scheduled:** Waiting for its execution time.
- **Running:** Currently being executed.
- **Retrying:** Waiting for another attempt after failure.
- **Complete:** Successfully executed.
- **Canceled:** Prevented from further execution.

Define how failed jobs and exhausted retries are represented.

### 2. Priority Queue

The scheduler should select eligible jobs according to their priority.

Jobs with higher priority should generally execute before lower-priority jobs, subject to their scheduled execution time.

Define how jobs with equal priority are ordered. Consider whether the system should guarantee fairness or allow lower-priority jobs to wait indefinitely under sustained high-priority traffic.

### 3. Worker Management

The scheduler should dispatch jobs to a bounded number of workers.

The system must track available worker capacity and prevent unlimited concurrent execution.

Define what happens when all workers are occupied and additional jobs become eligible.

### 4. Commands and Coordination

Job submission, execution, cancellation, and retry operations should be represented as explicit requests or commands.

Define how these operations are coordinated and how conflicting commands are handled.

For example, a cancellation request may arrive after a worker has already started executing the job.

### 5. Retry and Failure Handling

Jobs that fail may be retried according to a configurable policy.

The policy should consider:

- maximum attempt count;
- delay between attempts;
- exponential backoff;
- retryable and non-retryable failures;
- final failure after retry exhaustion.

A failed execution must not automatically imply that its external side effects were rolled back.

### 6. Cancellation

The scheduler should support cancellation of scheduled and running jobs.

Define whether running jobs can be interrupted, whether they must cooperate with cancellation requests, and what happens when cancellation arrives too late.

A canceled job must not be dispatched again through a delayed or duplicated scheduling operation.

### 7. Persistence and Crash Recovery

The scheduler should preserve enough job information to recover after an unexpected shutdown.

Consider:

- jobs submitted but not yet executed;
- jobs dispatched but not completed;
- jobs whose execution outcome is uncertain;
- retry attempts and their remaining budget;
- cancellation requests received before shutdown.

The recovery process must avoid blindly repeating external side effects.

## Suggested Completion Checklist

- [ ] Model jobs and their lifecycle states.
- [ ] Support immediate and delayed scheduling.
- [ ] Implement priority-based job selection.
- [ ] Define ordering for equal-priority jobs.
- [ ] Dispatch jobs to a bounded worker pool.
- [ ] Track job execution attempts.
- [ ] Implement configurable retry policies.
- [ ] Support job cancellation.
- [ ] Prevent invalid lifecycle transitions.
- [ ] Prevent unintended duplicate execution.
- [ ] Persist unfinished job information.
- [ ] Define crash-recovery behaviour.
- [ ] Handle worker capacity exhaustion.

## Testing Scenarios

At minimum, verify the following:

1. A submitted job can be scheduled.
2. A job does not execute before its scheduled time.
3. Higher-priority eligible jobs are selected according to the defined policy.
4. Equal-priority jobs follow the defined ordering.
5. Jobs execute within the configured worker capacity.
6. Failed jobs are retried within the configured retry budget.
7. Jobs are marked failed or otherwise finalized after retry exhaustion.
8. A scheduled job can be canceled before execution.
9. Cancellation of a running job follows the defined interruption policy.
10. Duplicate dispatch requests do not unintentionally repeat job effects.
11. Unfinished jobs can be recovered after a simulated restart.
12. Recovery does not blindly repeat operations with uncertain outcomes.

## Hints and Further Reading

The following chapters cover concepts relevant to this project:

- **Chapter 21 — Command:** Directly relevant to representing job operations as explicit commands.
- **Chapter 23 — Iterator:** Useful if job selection involves custom traversal or queue inspection.
- **Chapter 27 — State:** Relevant to job lifecycle transitions and valid operations.
- **Chapter 33 — Message Passing and Actor-Based Design:** Useful for coordination between the scheduler and workers.
- **Chapter 36 — Repository and Unit-of-Work Patterns:** Relevant to persisting job state and coordinating updates.
- **Chapter 55 — Send, Sync, and Concurrency-Aware Components:** Useful for worker coordination and shared state.
- **Chapter 56 — Atomic Operations and Synchronization Trade-offs:** Relevant to concurrent scheduling and state updates.
- **Chapter 58 — Cancellation and Resource Lifecycle:** Directly relevant to cancellation and worker shutdown.
- **Chapter 59 — Backpressure and Bounded Communication:** Relevant to worker capacity and queue saturation.

These references are guides for exploring the design, not a prescribed architecture.

## Possible Extensions

Once the initial scheduler works, consider adding:

- recurring jobs;
- cron-like scheduling;
- job dependencies;
- scheduled job priorities that change over time;
- worker pools specialized for different job categories;
- distributed scheduling across multiple instances;
- job timeouts;
- dead-letter queues;
- job execution history and metrics;
- administrative job inspection and management;
- graceful scheduler shutdown.

## Project Review

Before considering the project complete, review the following:

- Can a job execute before its scheduled time?
- Can duplicate dispatch cause duplicate side effects?
- Are priority and fairness handled deliberately?
- Can worker concurrency exceed the configured limit?
- Are retry attempts bounded?
- Is cancellation behaviour clear for running jobs?
- Can unfinished work be recovered after a crash?
- Can the scheduler distinguish an unexecuted job from one whose outcome is uncertain?

## Summary

This project focuses on scheduling, prioritization, and coordinating asynchronous work.

The central challenge is managing job lifecycle and execution reliably under concurrency, failures, cancellation, and unexpected shutdowns.

A scheduler is an orchestration service, not merely a generic queue wrapper.