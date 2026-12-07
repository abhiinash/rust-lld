# Chapter 73

# Final Project: Building a Durable Workflow Orchestration Platform

## Project Overview

Build a workflow orchestration platform that accepts jobs, coordinates their execution, manages workers, and tracks the complete lifecycle of every workflow.

The platform should allow users to:

- Submit individual jobs or multi-step workflows.
- Schedule work for immediate or future execution.
- Define dependencies between workflow steps.
- Execute jobs through a pool of workers.
- Retry failed operations according to configurable policies.
- Cancel running or pending work.
- Inspect execution history and failure information.
- Recover unfinished work after a process restart.
- Monitor system health, resource usage, and execution statistics.

The system should be useful as a standalone background-processing service, not merely a demonstration of design patterns.

### The central challenge

A job queue can store work, but a workflow platform must coordinate work reliably.

Consider a workflow that:

1. Downloads a file.
2. Validates its contents.
3. Processes the data.
4. Stores the result.
5. Sends a notification.

What happens if the process crashes after step three? What if a worker disappears while executing a job? What if a user submits the same workflow twice? What if cancellation arrives while an external operation is in progress?

The platform must define these behaviours rather than assuming that every operation succeeds.

---

# 1. Functional Requirements

## 1.1 Job Management

Users must be able to submit, inspect, cancel, and manage jobs.

A job should support:

- A unique identifier.
- A job type or handler identifier.
- Input data.
- Execution priority.
- Submission and scheduling timestamps.
- Current execution state.
- Attempt count.
- Timeout configuration.
- Execution result or failure information.
- Optional idempotency key.

The system must expose job status and relevant execution history.

## 1.2 Workflow Management

A workflow consists of multiple jobs connected by dependencies.

For example:

`Download → Validate → Process → Store → Notify`

The workflow engine must support:

- Creating workflows.
- Defining individual steps.
- Declaring dependencies.
- Tracking step completion.
- Starting eligible steps.
- Handling failed dependencies.
- Cancelling workflows.
- Reporting overall workflow status.

A step must not execute until its required dependencies have completed successfully.

The initial version may support a directed acyclic graph (DAG). Cyclic dependencies must be rejected.

## 1.3 Scheduling

The platform must support:

- Immediate execution.
- Delayed execution.
- Priority-based scheduling.
- Configurable retry delays.
- Execution deadlines.
- Per-job timeouts.

Scheduling must not depend on arbitrary polling intervals that make execution timing unpredictable.

## 1.4 Worker Management

Workers execute jobs independently of job submission.

The platform must support:

- Worker registration.
- Worker availability and health.
- Job assignment.
- Bounded execution concurrency.
- Worker shutdown.
- Detection of unresponsive workers.
- Recovery or reassignment of abandoned work.

Workers should be able to advertise the job types or capabilities they support.

## 1.5 Retry and Failure Management

Failures are expected.

The platform must distinguish between:

- Permanent failures.
- Transient failures.
- Timeouts.
- Cancellation.
- Worker failure.
- Uncertain execution outcomes.

Retry policies should support:

- Maximum attempts.
- Configurable delay.
- Exponential backoff.
- Optional jitter.
- A final failure state after retry exhaustion.

A failed job must not retry indefinitely.

## 1.6 Persistence and Recovery

Jobs and workflow state must survive process restarts.

The system must persist enough information to reconstruct:

- Submitted jobs.
- Workflow definitions.
- Execution states.
- Attempt counts.
- Scheduling information.
- Completed results.
- Failure details.
- Pending work.

The platform must reconcile jobs that were marked as running when the process or worker disappeared.

An in-memory queue alone is not sufficient for this requirement.

## 1.7 Monitoring and Inspection

Provide an operator-facing way to inspect:

- Active jobs.
- Pending jobs.
- Completed jobs.
- Failed jobs.
- Worker status.
- Queue depth.
- Retry counts.
- Execution duration.
- Workflow progress.

The initial interface may be a CLI or HTTP API. A graphical dashboard is an optional extension.

---

# 2. Domain Model

The domain should distinguish between the following concepts.

| Concept | Responsibility |
|---|---|
| Job | Represents one executable unit of work |
| Workflow | Represents a collection of related steps |
| Workflow Step | Represents a job and its dependencies |
| Worker | Executes assigned jobs |
| Job Attempt | Records one execution attempt |
| Queue | Holds eligible work awaiting execution |
| Scheduler | Determines when work becomes eligible |
| Retry Policy | Determines how failed work is retried |
| Execution Result | Records the outcome of an attempt |
| Event | Records an important state transition |
| Lease | Represents temporary ownership of assigned work |

Possible domain-specific types include:

- `JobId`
- `WorkflowId`
- `WorkerId`
- `AttemptId`
- `EventId`
- `JobType`
- `JobState`
- `WorkflowState`
- `Priority`
- `ExecutionDeadline`
- `RetryPolicy`

Use domain-specific types where they make invalid combinations or accidental identifier mixing harder.

## Job Lifecycle

A job may move through states such as:

- `Pending`
- `Scheduled`
- `Queued`
- `Running`
- `Retrying`
- `Succeeded`
- `Failed`
- `Canceled`

Define valid transitions explicitly.

For example:

- A pending job may become scheduled or queued.
- A queued job may become running.
- A running job may succeed, fail, or be canceled.
- A retryable failure may become retrying.
- A retrying job may return to the queue.
- A terminal job must not silently return to execution.

## Workflow Lifecycle

A workflow should track its overall progress independently of individual job states.

For example, a workflow may be:

- `Pending`
- `Running`
- `Succeeded`
- `Failed`
- `Canceled`

A workflow must not be marked successful while required steps remain incomplete.

---

# 3. System Invariants

These are conditions the platform must preserve.

1. Every job has a unique identity.
2. A workflow cannot contain cyclic dependencies.
3. A step cannot execute before its dependencies are satisfied.
4. A job cannot be assigned to multiple active workers at the same time under the platform's ownership rules.
5. A worker cannot exceed its configured execution capacity.
6. A terminal job state cannot be overwritten by a stale worker result.
7. Retry attempts cannot exceed the configured retry limit.
8. A canceled job must not be newly dispatched.
9. Duplicate submission with the same idempotency key must follow a defined policy.
10. Persistent state must remain recoverable after a process restart.
11. An expired worker lease must not allow an old worker to overwrite a newer execution result.
12. Workflow completion must reflect the actual completion state of its required steps.
13. Queue capacity and worker concurrency must be bounded.
14. Important state transitions must be observable and auditable.

Do not assume that a database transaction makes external side effects exactly-once. Payment requests, emails, file uploads, and other external operations may succeed even when the worker fails before recording their result.

The platform must account for uncertain outcomes and support idempotent operations where possible.

---

# 4. Core Capabilities

## 4.1 Submission API

Provide an interface for submitting jobs and workflows.

The API should validate input, reject invalid workflow definitions, and return identifiers that clients can use to inspect execution.

Consider duplicate submissions, invalid job types, oversized payloads, and malformed dependencies.

## 4.2 Workflow Dependency Management

Support workflows containing independent and dependent steps.

For example:

- Download and metadata extraction may run independently.
- Validation may depend on both.
- Processing may depend on validation.
- Notification may depend on successful storage.

The system should identify which steps are eligible to execute without running blocked steps prematurely.

## 4.3 Scheduling and Priority

The scheduler determines which jobs become eligible for execution.

It should account for:

- Scheduled execution time.
- Priority.
- Retry availability.
- Worker capabilities.
- Capacity constraints.

Define the ordering behaviour when multiple jobs have equal priority.

## 4.4 Worker Execution

Workers receive eligible jobs and report their outcomes.

Each execution should have an identifiable attempt and a clear ownership period.

The system should handle workers that become unresponsive, terminate unexpectedly, or return results after their ownership has expired.

## 4.5 Retry and Dead-Letter Handling

Failed jobs should be classified before retrying.

The platform should distinguish retryable failures from permanent failures.

Jobs that exhaust their retry budget should become inspectable terminal failures rather than disappearing from the system.

A dead-letter collection or equivalent mechanism should retain jobs requiring operator attention.

## 4.6 Cancellation

Support cancellation of pending, scheduled, queued, and running work.

Cancellation of running work requires particular care: the platform may request cancellation, but an external operation may already have taken effect.

The system must define what happens when a worker reports success after cancellation was requested.

## 4.7 Persistence and Event History

Persist important job and workflow transitions.

Maintain an execution history that can explain:

- When a job was submitted.
- When it became eligible.
- Which worker executed it.
- How many attempts occurred.
- Why an attempt failed.
- Whether it was canceled.
- When it reached a terminal state.

Consider the consistency requirements between state updates and event publication.

## 4.8 Resource and Capacity Management

The platform must protect itself against overload.

Define limits for:

- Pending jobs.
- Active workers.
- Concurrent executions.
- Per-user or per-tenant workloads.
- Payload sizes.
- Retry activity.
- Execution duration.

A system that accepts unlimited work without controlling resource consumption is not a reliable orchestration platform.

## 4.9 Observability

Provide structured logs, metrics, and execution history.

At minimum, expose:

- Submission rate.
- Queue depth.
- Job success and failure rates.
- Retry rate.
- Execution latency.
- Worker availability.
- Active execution count.
- Cancellation count.

Failures should contain enough context to investigate them without exposing secrets or sensitive payloads.

---

# 5. Architecture and Design Decisions

This project is deliberately not tied to one architecture.

You must evaluate the trade-offs and justify your decisions.

Consider the following questions:

### Application structure

- Should the first version be a modular monolith?
- Which responsibilities deserve independent boundaries?
- Which components need stable interfaces?
- Where should domain rules live?

### Persistence

- What information must be durable?
- How should job state and execution history remain consistent?
- What happens when persistence succeeds but event publication fails?
- Is an outbox or equivalent mechanism appropriate?

### Concurrency

- Which state requires synchronization?
- Which operations can be performed independently?
- Where would message passing be simpler than shared mutable state?
- How should worker concurrency be limited?

### Distribution

- Can multiple workers safely execute jobs?
- How is ownership of a job established?
- What prevents an expired worker from publishing a stale result?
- How does the system behave during network partitions?

### Extensibility

- How are new job handlers registered?
- Can different workers support different capabilities?
- Should external integrations use traits, generics, or dynamic dispatch?
- Which extension points genuinely need to be configurable?

Document the alternatives you considered and why you selected your final design.

---

# 6. Progressive Implementation Tracker

This project is intentionally divided into milestones. Each milestone should leave the system in a usable state.

Do not treat the checklist as a requirement to implement every advanced feature before having something that works.

## Milestone 0 — Requirements and Design

**Goal:** Establish the system's behaviour before implementation.

- [ ] Write functional requirements.
- [ ] Define the core domain entities.
- [ ] Define job and workflow state transitions.
- [ ] Identify system invariants.
- [ ] Define failure categories.
- [ ] Document expected cancellation behaviour.
- [ ] Identify persistence requirements.
- [ ] Compare at least two architectural approaches.
- [ ] Record the major design decisions and trade-offs.

**Completion condition:** You can explain what the system guarantees and what it does not guarantee.

## Milestone 1 — Core Job Engine

<badge color="success">First working milestone</badge>

**Goal:** Execute jobs in a single process.

- [ ] Implement job identifiers and domain types.
- [ ] Implement job submission.
- [ ] Implement job state transitions.
- [ ] Implement a basic in-memory queue.
- [ ] Implement job handler registration.
- [ ] Execute jobs using a worker.
- [ ] Record execution results.
- [ ] Handle basic failures.
- [ ] Prevent invalid state transitions.
- [ ] Add unit tests for the job lifecycle.

**Completion condition:** A user can submit a job, have it executed, and inspect its result.

## Milestone 2 — Scheduling and Worker Pool

**Goal:** Support concurrent and controlled execution.

- [ ] Add multiple workers.
- [ ] Implement bounded execution concurrency.
- [ ] Add job priorities.
- [ ] Add delayed scheduling.
- [ ] Implement worker registration.
- [ ] Track worker availability.
- [ ] Define behaviour when no worker is available.
- [ ] Add graceful worker shutdown.
- [ ] Test concurrent job execution.
- [ ] Test capacity limits and queue saturation.

**Completion condition:** Multiple jobs can execute concurrently without exceeding configured resource limits.

## Milestone 3 — Retry, Timeout, and Cancellation

**Goal:** Make failure behaviour explicit.

- [ ] Introduce retry policies.
- [ ] Implement maximum attempt limits.
- [ ] Add exponential backoff.
- [ ] Add optional retry jitter.
- [ ] Implement execution timeouts.
- [ ] Add job cancellation.
- [ ] Handle cancellation during execution.
- [ ] Distinguish retryable and permanent failures.
- [ ] Add dead-letter handling.
- [ ] Test retry exhaustion.
- [ ] Test cancellation and timeout races.

**Completion condition:** The system handles ordinary execution failures without losing control of job state.

## Milestone 4 — Persistence and Recovery

**Goal:** Make execution state survive process restarts.

- [ ] Select a persistent storage backend.
- [ ] Persist job definitions.
- [ ] Persist state transitions.
- [ ] Persist execution attempts.
- [ ] Persist scheduling information.
- [ ] Restore pending jobs after restart.
- [ ] Reconcile jobs left in a running state.
- [ ] Define recovery behaviour for abandoned work.
- [ ] Handle duplicate submissions.
- [ ] Add idempotency support.
- [ ] Test process restart during execution.
- [ ] Test persistence failures.

**Completion condition:** Restarting the application does not silently erase submitted work or leave execution state permanently inconsistent.

## Milestone 5 — Workflow Engine

**Goal:** Execute jobs with dependencies.

- [ ] Introduce workflow identifiers.
- [ ] Define workflow and step models.
- [ ] Support workflow submission.
- [ ] Validate dependency graphs.
- [ ] Reject cyclic dependencies.
- [ ] Identify eligible workflow steps.
- [ ] Execute independent steps concurrently.
- [ ] Block steps whose dependencies have not completed.
- [ ] Track overall workflow status.
- [ ] Define failure propagation.
- [ ] Support workflow cancellation.
- [ ] Test partial workflow failure and recovery.

**Completion condition:** A multi-step workflow can execute, recover, and report its overall state correctly.

## Milestone 6 — Reliable Worker Coordination

**Goal:** Support workers operating independently of the main process.

- [ ] Define worker registration and identity.
- [ ] Introduce job ownership or leases.
- [ ] Add lease expiration.
- [ ] Implement worker heartbeats.
- [ ] Detect abandoned execution.
- [ ] Reassign eligible abandoned work.
- [ ] Prevent stale workers from overwriting newer results.
- [ ] Handle worker disconnection.
- [ ] Test worker failure during execution.
- [ ] Test delayed worker responses.

**Completion condition:** Worker failure does not permanently strand work, and stale execution results cannot corrupt current state.

## Milestone 7 — External API and Operations

**Goal:** Make the platform usable by other applications and operators.

- [ ] Expose a job submission API.
- [ ] Expose workflow submission.
- [ ] Add job and workflow inspection.
- [ ] Add cancellation endpoints.
- [ ] Add worker status inspection.
- [ ] Add structured logging.
- [ ] Add execution metrics.
- [ ] Add health checks.
- [ ] Add authentication.
- [ ] Add authorization for administrative operations.
- [ ] Validate request sizes and input.
- [ ] Document the public API.

**Completion condition:** Another application can submit and inspect work without accessing internal implementation details.

## Milestone 8 — Advanced Reliability and Scaling

**Goal:** Move toward a production-oriented distributed system.

- [ ] Support multiple scheduler instances or define a single-scheduler guarantee.
- [ ] Introduce tenant isolation.
- [ ] Add per-tenant quotas.
- [ ] Add rate limiting.
- [ ] Define queue fairness.
- [ ] Add backpressure policies.
- [ ] Evaluate transactional outbox requirements.
- [ ] Handle uncertain external side effects.
- [ ] Add event replay or audit reconstruction where appropriate.
- [ ] Evaluate horizontal scaling.
- [ ] Test network failures and partial outages.
- [ ] Add load and stress tests.
- [ ] Document operational limits and recovery procedures.

**Completion condition:** The system has documented behaviour under overload, worker failure, persistence failure, and partial infrastructure outages.

---

# 7. Testing Strategy

Testing should progress alongside implementation.

## Domain Tests

- Invalid state transitions.
- Duplicate identifiers.
- Invalid workflow dependencies.
- Cyclic workflow definitions.
- Retry policy boundaries.
- Terminal state protection.

## Concurrency Tests

- Multiple workers competing for available work.
- Worker capacity limits.
- Concurrent cancellation and completion.
- Duplicate dispatch.
- Stale worker responses.
- Queue saturation.

## Persistence and Recovery Tests

- Application restart with pending jobs.
- Restart with running jobs.
- Interrupted state updates.
- Duplicate submissions.
- Persistence outage.
- Recovery after worker disappearance.

## Workflow Tests

- Independent steps executing concurrently.
- Dependent steps waiting for prerequisites.
- Failure propagation.
- Retry of an individual step.
- Cancellation of a workflow.
- Recovery of a partially completed workflow.

## Failure Injection

Deliberately introduce failures:

- Terminate a worker during execution.
- Make the storage backend unavailable.
- Delay worker responses.
- Saturate queues.
- Interrupt an external operation.
- Restart the application during a state transition.

The objective is to verify system guarantees under failure, not merely demonstrate successful execution.

---

# 8. Advanced Extensions

These are optional directions once the core platform is stable.

## Workflow Features

- Recurring workflows.
- Cron-style scheduling.
- Workflow templates.
- Conditional execution.
- Parallel branches and joins.
- Human approval steps.
- Workflow versioning.
- Compensation workflows.

## Infrastructure

- Distributed message broker.
- Multiple storage backends.
- Worker pools by capability.
- Multi-region execution.
- Distributed rate limiting.
- Dynamic worker scaling.
- External event ingestion.

## Developer Experience

- CLI client.
- Web dashboard.
- Workflow visualization.
- Job handler SDK.
- Configuration files.
- Local development mode.
- Workflow execution simulator.

## Security and Isolation

- Per-tenant access control.
- Secret management.
- Payload encryption.
- Worker capability restrictions.
- Process-isolated job execution.
- Audit log protection.

---

# 9. Relevant Chapters

The following chapters are especially useful while developing this project.

| Chapter | Concepts to revisit |
|---|---|
| 6 | Interfaces, dependency inversion, dependency injection |
| 11 | Builder |
| 17 | Facade |
| 21 | Command |
| 25 | Strategy |
| 27 | State |
| 28 | Observer |
| 32 | Event-driven architecture |
| 33 | Message passing and actor model |
| 35 | Middleware and pipelines |
| 36 | Repository and unit of work |
| 38 | Hexagonal architecture |
| 41 | Error handling |
| 44 | Ownership-driven architecture |
| 45 | Lifetimes and API design |
| 46 | Shared ownership and interior mutability |
| 48 | Trait objects and dispatch |
| 49 | Type-state |
| 50 | Newtypes |
| 52 | Compile-time-validated builders |
| 55 | Send and Sync |
| 56 | Atomics and synchronization |
| 57 | Async traits |
| 58 | Cancellation and resource lifecycle |
| 59 | Backpressure |
| 60 | Extensibility |

These are references, not a mandatory list of patterns to implement. Use a concept when it solves a real problem in the platform.

---

# 10. Final Design Review

Before declaring the project complete, answer these questions in a design document.

### Correctness

- What guarantees does job submission provide?
- Can a job execute more than once?
- How are duplicate submissions handled?
- How are stale worker results rejected?
- What happens when an external operation succeeds but its result cannot be persisted?

### Architecture

- Which components own domain rules?
- Which components own infrastructure concerns?
- Are abstractions justified by actual variation?
- Are module boundaries based on responsibilities?
- Could the system be simpler without losing important guarantees?

### Rust Design

- Where is ownership transferred?
- Which resources use RAII?
- Where are shared ownership and synchronization necessary?
- Which interfaces use generics, and which use trait objects?
- Are errors expressed in domain terms?
- Are async cancellation and resource cleanup handled correctly?

### Reliability

- What happens during a process crash?
- What happens during a worker crash?
- What happens when the database is unavailable?
- Can the platform recover from partially completed work?
- Are retries safe?
- Are resource limits enforced?

### Operations

- Can an operator understand why a job failed?
- Can problematic jobs be inspected and retried safely?
- Can the service shut down gracefully?
- Are system limits documented?
- Can the platform be monitored under load?

---

# 11. Deliverables

The final project should contain:

- [ ] A working Rust application.
- [ ] A documented domain model.
- [ ] A system architecture diagram.
- [ ] A record of major design decisions and alternatives.
- [ ] A documented API or CLI.
- [ ] Automated unit and integration tests.
- [ ] Failure and recovery tests.
- [ ] Example job handlers.
- [ ] At least one multi-step workflow.
- [ ] Configuration and deployment instructions.
- [ ] Operational and recovery documentation.
- [ ] A final review of architectural trade-offs.

## Final Project Summary

This project brings together the central ideas of the book:

- Domain modeling and invariants.
- Composition and dependency inversion.
- State machines and command processing.
- Strategy and event-driven architecture.
- Repository boundaries and persistence.
- Ownership and resource lifecycle.
- Trait objects, generics, and type-state.
- Concurrency, synchronization, and message passing.
- Async execution and cancellation.
- Bounded communication and backpressure.
- Extensibility and system-level trade-offs.

The objective is not to implement every design pattern in the textbook.

The objective is to build a system whose design can be explained, whose behaviour is predictable, whose failures are recoverable, and whose complexity is justified by actual requirements.

Start with a reliable job engine. Grow it into a workflow platform. Then decide how far its architecture needs to evolve.