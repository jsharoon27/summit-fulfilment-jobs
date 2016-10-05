# Summit Fulfilment Jobs

> Fulfilment as durable state: interrupted work resumes rather than duplicating a shipment, a notification or a refund.

| | |
|---|---|
| **Context** | Backcountry -- Full-Stack Engineer |
| **Period** | Sep 2014 - Mar 2017 |
| **Location** | Park City, UT |
| **Active development** | 2016-09-05 to 2016-10-05 |

Everything that happens after an order is paid. Picking, packing, carrier rating, tracking, notifications and returns each carry their own lifecycle, so an interrupted run resumes from a recorded position instead of repeating an action a customer would notice twice. Outbound calls are retried under a bounded policy and every attempt is kept, which is what makes a 'the customer never got the email' question answerable.

## Technology

JavaScript, Node.js, Express, asynchronous jobs, durable state, idempotent actions, retries, carrier integration, webhooks, SQL, integration testing, Docker, CI/CD.

## Domain modules

| Module | Entity | Responsibility |
|---|---|---|
| `warehouses` | `Warehouse` | A place stock is picked from, with the cutoff and capacity that decide what can still ship today |
| `carriers` | `Carrier` | A shipping partner and the envelope it will accept, so an unshippable parcel is caught before the label is bought |
| `job_runs` | `JobRun` | One execution of a background job, keeping the counters that say how much of it actually completed |
| `shipments` | `Shipment` | One parcel's journey from a warehouse to a doorstep. The row a customer service question is answered from |
| `packages` | `Package` | A physical box inside a shipment, with the dimensions the carrier bills on |
| `pick_tasks` | `PickTask` | Work handed to the floor. Short picks are a state, not an exception thrown away in a log |
| `rate_quotes` | `RateQuote` | A price a carrier gave for a shipment, kept with its expiry so a stale quote cannot be booked against |
| `returns` | `Return` | A parcel coming back, tracked through inspection so a refund is issued against a decision rather than a promise |
| `notifications` | `Notification` | A message sent to a customer about their parcel, retried under a bounded policy and never silently dropped |
| `outbound_webhooks` | `OutboundWebhook` | A fulfilment event pushed to an integration partner, with a retry budget that is spent rather than looped forever |

## Repository layout

Every module follows the same layering, and each layer is reviewed
independently:

```
models      -- entity shape, enums and row mapping
schemas     -- request validation and coercion
repository  -- SQL access, filtering and pagination
service     -- business rules, state transitions, derived values
routes      -- transport binding and error translation
tests       -- service rules and HTTP contract, per module
```

## Notes

This repository is a personal reference implementation written to
document the architecture and engineering practices used during the
role above. It contains no employer source code, proprietary data or
customer information.
