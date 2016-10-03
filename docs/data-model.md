# Data model

Field types below are the logical types used across the codebase.
They are mapped once, in the persistence layer, rather than being
re-interpreted by each module.

## `warehouses`

A place stock is picked from, with the cutoff and capacity that decide what can still ship today.

| Column | Type | Required | Notes |
|---|---|---|---|
| `code` | slug | yes | unique |
| `name` | str | yes | max length 140 |
| `status` | enum | yes | one of `planned`, `active`, `paused`, `closed` |
| `tier` | enum | yes | one of `regional`, `national`, `overflow`, `partner` |
| `region` | slug | yes | -- |
| `timezone` | str | yes | max length 64 |
| `cutoff_hour` | int | yes | min 0; max 23 |
| `capacity_per_day` | int | yes | -- |
| `staff_count` | int | yes | min 1 |
| `supports_hazmat` | bool | yes | -- |
| `supports_freight` | bool | yes | -- |
| `notes` | str | no | max length 400 |

## `carriers`

A shipping partner and the envelope it will accept, so an unshippable parcel is caught before the label is bought.

| Column | Type | Required | Notes |
|---|---|---|---|
| `code` | slug | yes | unique |
| `name` | str | yes | max length 140 |
| `status` | enum | yes | one of `evaluating`, `active`, `suspended`, `retired` |
| `integration` | enum | yes | one of `api`, `edi`, `portal`, `manual` |
| `tracking_url_template` | str | yes | max length 300 |
| `max_weight_grams` | int | yes | -- |
| `max_parcel_value_cents` | money | yes | -- |
| `sla_hours` | int | yes | -- |
| `supports_signature` | bool | yes | -- |
| `supports_insurance` | bool | yes | -- |
| `contract_note` | str | no | max length 400 |

## `job_runs`

One execution of a background job, keeping the counters that say how much of it actually completed.

| Column | Type | Required | Notes |
|---|---|---|---|
| `name` | slug | yes | -- |
| `run_key` | slug | yes | unique |
| `status` | enum | yes | one of `queued`, `running`, `succeeded`, `failed`, `cancelled`, `skipped` |
| `trigger` | enum | yes | one of `schedule`, `manual`, `event`, `retry` |
| `started_at` | ts | yes | -- |
| `finished_at` | ts | no | -- |
| `processed` | int | yes | min 0 |
| `succeeded_count` | int | yes | min 0 |
| `failed_count` | int | yes | min 0 |
| `duration_ms` | int | yes | min 0 |
| `attempt` | int | yes | min 1 |
| `failure_detail` | str | no | max length 400 |

## `shipments`

One parcel's journey from a warehouse to a doorstep. The row a customer service question is answered from.

| Column | Type | Required | Notes |
|---|---|---|---|
| `warehouse_id` | ref | yes | references `warehouses` |
| `carrier_id` | ref | yes | references `carriers` |
| `reference` | slug | yes | unique |
| `order_reference` | slug | yes | -- |
| `status` | enum | yes | one of `draft`, `awaiting_pick`, `picked`, `packed`, `manifested`, `in_transit`, `delivered`, `exception`, `cancelled` |
| `service_level` | enum | yes | one of `economy`, `standard`, `express`, `overnight` |
| `weight_grams` | int | yes | -- |
| `declared_value_cents` | money | yes | -- |
| `ship_by` | ts | yes | -- |
| `shipped_at` | ts | no | -- |
| `tracking_number` | str | no | max length 64 |
| `exception_reason` | str | no | max length 300 |

## `packages`

A physical box inside a shipment, with the dimensions the carrier bills on.

| Column | Type | Required | Notes |
|---|---|---|---|
| `shipment_id` | ref | yes | references `shipments` |
| `sequence` | int | yes | -- |
| `tracking_number` | str | yes | max length 64 |
| `status` | enum | yes | one of `pending`, `labelled`, `scanned`, `delivered`, `lost`, `damaged` |
| `length_mm` | int | yes | min 1 |
| `width_mm` | int | yes | min 1 |
| `height_mm` | int | yes | min 1 |
| `weight_grams` | int | yes | -- |
| `dimensional_weight_grams` | int | yes | min 0 |
| `contents_note` | str | no | max length 300 |

## `pick_tasks`

Work handed to the floor. Short picks are a state, not an exception thrown away in a log.

| Column | Type | Required | Notes |
|---|---|---|---|
| `shipment_id` | ref | yes | references `shipments` |
| `warehouse_id` | ref | yes | references `warehouses` |
| `status` | enum | yes | one of `queued`, `assigned`, `picking`, `picked`, `short`, `cancelled` |
| `priority` | enum | yes | one of `low`, `normal`, `high`, `rush` |
| `assignee` | slug | no | -- |
| `zone` | slug | yes | -- |
| `requested_units` | int | yes | min 1 |
| `picked_units` | int | yes | min 0 |
| `queued_at` | ts | yes | -- |
| `completed_at` | ts | no | -- |
| `short_reason` | str | no | max length 300 |

## `rate_quotes`

A price a carrier gave for a shipment, kept with its expiry so a stale quote cannot be booked against.

| Column | Type | Required | Notes |
|---|---|---|---|
| `shipment_id` | ref | yes | references `shipments` |
| `carrier_id` | ref | yes | references `carriers` |
| `status` | enum | yes | one of `requested`, `quoted`, `selected`, `expired`, `failed` |
| `service_code` | slug | yes | -- |
| `amount_cents` | money | yes | -- |
| `currency` | slug | yes | -- |
| `transit_days` | int | yes | min 0 |
| `quoted_at` | ts | yes | -- |
| `expires_at` | ts | yes | -- |
| `is_negotiated` | bool | yes | -- |
| `failure_reason` | str | no | max length 300 |

## `returns`

A parcel coming back, tracked through inspection so a refund is issued against a decision rather than a promise.

| Column | Type | Required | Notes |
|---|---|---|---|
| `shipment_id` | ref | yes | references `shipments` |
| `rma_reference` | slug | yes | unique |
| `status` | enum | yes | one of `requested`, `approved`, `in_transit`, `received`, `inspected`, `refunded`, `rejected` |
| `reason` | enum | yes | one of `changed_mind`, `damaged`, `wrong_item`, `not_as_described`, `late_delivery` |
| `units` | int | yes | min 1 |
| `restock_units` | int | yes | min 0 |
| `refund_cents` | money | yes | -- |
| `requested_at` | ts | yes | -- |
| `received_at` | ts | no | -- |
| `inspection_note` | str | no | max length 400 |

## `notifications`

A message sent to a customer about their parcel, retried under a bounded policy and never silently dropped.

| Column | Type | Required | Notes |
|---|---|---|---|
| `shipment_id` | ref | yes | references `shipments` |
| `channel` | enum | yes | one of `email`, `sms`, `push`, `webhook` |
| `template` | slug | yes | -- |
| `status` | enum | yes | one of `queued`, `sending`, `sent`, `failed`, `suppressed` |
| `recipient_hash` | str | yes | max length 64 |
| `attempt` | int | yes | min 1 |
| `queued_at` | ts | yes | -- |
| `sent_at` | ts | no | -- |
| `provider_reference` | slug | no | -- |
| `failure_detail` | str | no | max length 300 |

## `outbound_webhooks`

A fulfilment event pushed to an integration partner, with a retry budget that is spent rather than looped forever.

| Column | Type | Required | Notes |
|---|---|---|---|
| `shipment_id` | ref | yes | references `shipments` |
| `endpoint_url` | str | yes | max length 500 |
| `event_type` | slug | yes | -- |
| `status` | enum | yes | one of `pending`, `delivering`, `delivered`, `failed`, `abandoned` |
| `signature` | str | yes | max length 200 |
| `attempt` | int | yes | min 1 |
| `max_attempts` | int | yes | min 1 |
| `response_code` | int | no | -- |
| `first_queued_at` | ts | yes | -- |
| `next_attempt_at` | ts | yes | -- |
| `failure_detail` | str | no | max length 300 |
