# Architecture

Everything that happens after an order is paid. Picking, packing, carrier rating, tracking, notifications and returns each carry their own lifecycle, so an interrupted run resumes from a recorded position instead of repeating an action a customer would notice twice. Outbound calls are retried under a bounded policy and every attempt is kept, which is what makes a 'the customer never got the email' question answerable.

## Layering

1. `model` -- the shape of an entity and how it maps to a row.
2. `schema` -- what a request may contain, and nothing about storage.
3. `repository` -- every SQL statement for one table, and no rules.
4. `service` -- the rules, the state machine and the derived reads.
5. `routes` -- scope checks, transport binding, response shaping.

The dependency direction is strictly downward. A repository never
imports a service, and a service never imports transport types. That
keeps the business rules testable without constructing an HTTP request
and makes it obvious which layer a defect belongs to.

## Principles

- A rule lives in exactly one place, and that place is a service.
- An error code is part of the contract and is never reworded.
- State changes go through the state machine, never a direct assignment.
- A repository returns entities, never rows.
- Validation runs before a service method is entered.
- Nothing outside `db.js` knows which driver is in use.

## Module inventory

### `warehouses`

A place stock is picked from, with the cutoff and capacity that decide what can still ship today.

State field `status`: `planned`, `active`, `paused`, `closed`.

| From | Allowed next |
|---|---|
| `planned` | `active`, `closed` |
| `active` | `paused`, `closed` |
| `paused` | `active`, `closed` |

Terminal: `closed`.

Enforced rules:

- `warehouse_code_taken` -- A warehouse code appears on every shipment and must be unique
- `invalid_capacity` -- A warehouse with no daily capacity cannot be routed to
- `capacity_above_ceiling` -- A declared capacity above one hundred thousand a day is a typo
- `notes_required` -- A partner-operated site must record the terms it runs under

Derived reads:

- `is_operational` (bool) -- in_set(status, active, paused)
- `handling_flags` (int) -- count_true(supports_hazmat, supports_freight)
- `capacity_band` (str) -- bucket(capacity_per_day, 500, small, 5000, medium, 25000, large, hub)

### `carriers`

A shipping partner and the envelope it will accept, so an unshippable parcel is caught before the label is bought.

State field `status`: `evaluating`, `active`, `suspended`, `retired`.

| From | Allowed next |
|---|---|
| `evaluating` | `active`, `retired` |
| `active` | `suspended`, `retired` |
| `suspended` | `active`, `retired` |

Terminal: `retired`.

Enforced rules:

- `carrier_code_taken` -- A carrier code appears on every label and must be unique
- `invalid_weight_limit` -- A carrier that accepts no weight cannot be rated against
- `weight_limit_above_ceiling` -- A parcel limit above a tonne is freight, not parcel
- `invalid_sla` -- A carrier with no service target cannot be held to one
- `sla_too_long` -- A service target beyond thirty days is not a target
- `contract_note_required` -- A manually booked carrier must record how a booking is placed

Derived reads:

- `is_bookable` (bool) -- eq(status, active)
- `service_flags` (int) -- count_true(supports_signature, supports_insurance)
- `sla_band` (str) -- bucket(sla_hours, 24, next_day, 72, standard, 168, economy, slow)

### `job_runs`

One execution of a background job, keeping the counters that say how much of it actually completed.

State field `status`: `queued`, `running`, `succeeded`, `failed`, `cancelled`, `skipped`.

| From | Allowed next |
|---|---|
| `queued` | `running`, `cancelled`, `skipped` |
| `running` | `succeeded`, `failed`, `cancelled` |
| `failed` | `queued` |

Terminal: `succeeded`, `cancelled`, `skipped`.

Enforced rules:

- `run_key_taken` -- A run key identifies exactly one execution
- `run_time_inverted` -- A run cannot record a finish earlier than its start
- `counter_inconsistent` -- A run cannot succeed on more items than it processed
- `attempt_above_ceiling` -- A job is re-run at most ten times before it is escalated
- `run_settled` -- A finished run is a historical record

Derived reads:

- `is_settled` (bool) -- in_set(status, succeeded, cancelled, skipped)
- `success_rate` (float) -- pct(succeeded_count, processed)
- `throughput_band` (str) -- bucket(processed, 100, light, 5000, normal, 50000, heavy, bulk)

### `shipments`

One parcel's journey from a warehouse to a doorstep. The row a customer service question is answered from.

State field `status`: `draft`, `awaiting_pick`, `picked`, `packed`, `manifested`, `in_transit`, `delivered`, `exception`, `cancelled`.

| From | Allowed next |
|---|---|
| `draft` | `awaiting_pick`, `cancelled` |
| `awaiting_pick` | `picked`, `exception`, `cancelled` |
| `picked` | `packed`, `exception` |
| `packed` | `manifested`, `exception` |
| `manifested` | `in_transit`, `exception` |
| `in_transit` | `delivered`, `exception` |
| `exception` | `awaiting_pick`, `cancelled` |

Terminal: `delivered`, `cancelled`.

Enforced rules:

- `unknown_warehouse` -- The warehouse a shipment leaves from must exist
- `unknown_carrier` -- The carrier a shipment is booked with must exist
- `warehouse_closed` -- A closed warehouse cannot be assigned new shipments
- `shipment_reference_taken` -- A shipment reference is quoted to the customer and must be unique
- `invalid_weight` -- A shipment must have a weight before it can be rated
- `weight_above_ceiling` -- A parcel above a tonne must be booked as freight
- `exception_reason_required` -- A shipment in exception must record what went wrong
- `tracking_required` -- An overnight shipment must carry a tracking number

Derived reads:

- `is_settled` (bool) -- in_set(status, delivered, cancelled)
- `is_in_flight` (bool) -- in_set(status, manifested, in_transit)
- `weight_band` (str) -- bucket(weight_grams, 1000, light, 10000, standard, 30000, heavy, freight)

Depends on: `warehouses`, `carriers`.

### `packages`

A physical box inside a shipment, with the dimensions the carrier bills on.

State field `status`: `pending`, `labelled`, `scanned`, `delivered`, `lost`, `damaged`.

| From | Allowed next |
|---|---|
| `pending` | `labelled`, `damaged` |
| `labelled` | `scanned`, `lost`, `damaged` |
| `scanned` | `delivered`, `lost`, `damaged` |

Terminal: `delivered`, `lost`, `damaged`.

Enforced rules:

- `unknown_shipment` -- The shipment a package belongs to must exist
- `invalid_sequence` -- Package numbering starts at one
- `sequence_above_ceiling` -- A shipment is capped at fifty packages
- `invalid_weight` -- A package must have a weight before a label can be bought
- `weight_above_ceiling` -- A package above a tonne is freight
- `contents_note_required` -- A damaged package must record what was in it for the claim

Derived reads:

- `is_settled` (bool) -- in_set(status, delivered, lost, damaged)
- `dimensional_surcharge_grams` (int) -- diff(dimensional_weight_grams, weight_grams)

Depends on: `shipments`.

### `pick_tasks`

Work handed to the floor. Short picks are a state, not an exception thrown away in a log.

State field `status`: `queued`, `assigned`, `picking`, `picked`, `short`, `cancelled`.

| From | Allowed next |
|---|---|
| `queued` | `assigned`, `cancelled` |
| `assigned` | `picking`, `cancelled` |
| `picking` | `picked`, `short` |
| `short` | `assigned`, `cancelled` |

Terminal: `picked`, `cancelled`.

Enforced rules:

- `unknown_shipment` -- The shipment a pick task serves must exist
- `unknown_warehouse` -- The warehouse a pick task runs in must exist
- `picked_above_requested` -- More units cannot be picked than were asked for
- `requested_units_above_ceiling` -- A single pick task is capped at five thousand units
- `task_time_inverted` -- A pick task cannot complete before it was queued
- `short_reason_required` -- A short pick must record why the units were not found
- `assignee_required` -- A rush task must name who is picking it

Derived reads:

- `is_open` (bool) -- in_set(status, queued, assigned, picking)
- `fill_pct` (float) -- pct(picked_units, requested_units)
- `shortfall_units` (int) -- diff(requested_units, picked_units)

Depends on: `shipments`, `warehouses`.

### `rate_quotes`

A price a carrier gave for a shipment, kept with its expiry so a stale quote cannot be booked against.

State field `status`: `requested`, `quoted`, `selected`, `expired`, `failed`.

| From | Allowed next |
|---|---|
| `requested` | `quoted`, `failed` |
| `quoted` | `selected`, `expired` |
| `failed` | `requested` |

Terminal: `selected`, `expired`.

Enforced rules:

- `unknown_shipment` -- The shipment a quote prices must exist
- `unknown_carrier` -- The carrier that gave a quote must exist
- `invalid_amount` -- A quote of zero is not a quote
- `amount_above_ceiling` -- A quote above one hundred thousand needs manual review
- `quote_window_inverted` -- A quote cannot expire before it was issued
- `transit_above_ceiling` -- A transit estimate beyond ninety days is not a shipping quote

Derived reads:

- `is_actionable` (bool) -- in_set(status, quoted, selected)
- `cost_per_transit_day` (float) -- ratio(amount_cents, transit_days)

Depends on: `shipments`, `carriers`.

### `returns`

A parcel coming back, tracked through inspection so a refund is issued against a decision rather than a promise.

State field `status`: `requested`, `approved`, `in_transit`, `received`, `inspected`, `refunded`, `rejected`.

| From | Allowed next |
|---|---|
| `requested` | `approved`, `rejected` |
| `approved` | `in_transit`, `rejected` |
| `in_transit` | `received` |
| `received` | `inspected` |
| `inspected` | `refunded`, `rejected` |

Terminal: `refunded`, `rejected`.

Enforced rules:

- `unknown_shipment` -- The shipment a return refers to must exist
- `rma_reference_taken` -- An RMA reference is printed on the label and must be unique
- `restock_above_units` -- More units cannot be restocked than were returned
- `units_above_ceiling` -- A single return is capped at five hundred units
- `return_time_inverted` -- A return cannot be received before it was requested
- `inspection_note_required` -- A damage return must record what the inspection found

Derived reads:

- `is_settled` (bool) -- in_set(status, refunded, rejected)
- `restock_pct` (float) -- pct(restock_units, units)

Depends on: `shipments`.

### `notifications`

A message sent to a customer about their parcel, retried under a bounded policy and never silently dropped.

State field `status`: `queued`, `sending`, `sent`, `failed`, `suppressed`.

| From | Allowed next |
|---|---|
| `queued` | `sending`, `suppressed` |
| `sending` | `sent`, `failed` |
| `failed` | `queued`, `suppressed` |

Terminal: `sent`, `suppressed`.

Enforced rules:

- `unknown_shipment` -- The shipment a notification is about must exist
- `attempt_above_ceiling` -- A notification is attempted at most six times
- `notification_time_inverted` -- A notification cannot be sent before it was queued
- `provider_reference_required` -- A webhook notification must record the reference to correlate on

Derived reads:

- `is_settled` (bool) -- in_set(status, sent, suppressed)
- `was_delivered` (bool) -- eq(status, sent)

Depends on: `shipments`.

### `outbound_webhooks`

A fulfilment event pushed to an integration partner, with a retry budget that is spent rather than looped forever.

State field `status`: `pending`, `delivering`, `delivered`, `failed`, `abandoned`.

| From | Allowed next |
|---|---|
| `pending` | `delivering`, `abandoned` |
| `delivering` | `delivered`, `failed` |
| `failed` | `delivering`, `abandoned` |

Terminal: `delivered`, `abandoned`.

Enforced rules:

- `unknown_shipment` -- The shipment a webhook reports on must exist
- `attempt_above_budget` -- A webhook cannot record more attempts than its budget allows
- `max_attempts_above_ceiling` -- A webhook is retried at most twenty times
- `attempt_schedule_inverted` -- The next attempt cannot be scheduled before the first queueing
- `webhook_settled` -- A delivered or abandoned webhook is a historical record

Derived reads:

- `is_settled` (bool) -- in_set(status, delivered, abandoned)
- `attempts_left` (int) -- diff(max_attempts, attempt)

Depends on: `shipments`.
