# HTTP API

All endpoints are mounted under `/api`. Requests and
responses are JSON. Every error response carries a stable machine
readable `code` alongside the human readable `message`.

```json
{
  "error": {
    "code": "validation_failed",
    "message": "Request body failed validation",
    "details": [{"field": "status", "issue": "not_a_valid_choice"}]
  }
}
```

## Warehouses

A place stock is picked from, with the cutoff and capacity that decide what can still ship today.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/warehouses` | List with filters and pagination |
| `POST` | `/api/warehouses` | Create a new warehous |
| `GET` | `/api/warehouses/{id}` | Fetch one warehous |
| `PATCH` | `/api/warehouses/{id}` | Apply a partial update |
| `POST` | `/api/warehouses/{id}/transition` | Move `status` to a new state |
| `DELETE` | `/api/warehouses/{id}` | Remove a warehous |

Supported list filters: `status`, `tier`.

## Carriers

A shipping partner and the envelope it will accept, so an unshippable parcel is caught before the label is bought.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/carriers` | List with filters and pagination |
| `POST` | `/api/carriers` | Create a new carrier |
| `GET` | `/api/carriers/{id}` | Fetch one carrier |
| `PATCH` | `/api/carriers/{id}` | Apply a partial update |
| `POST` | `/api/carriers/{id}/transition` | Move `status` to a new state |
| `DELETE` | `/api/carriers/{id}` | Remove a carrier |

Supported list filters: `status`, `integration`.

## Job Runs

One execution of a background job, keeping the counters that say how much of it actually completed.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/job-runs` | List with filters and pagination |
| `POST` | `/api/job-runs` | Create a new job_run |
| `GET` | `/api/job-runs/{id}` | Fetch one job_run |
| `PATCH` | `/api/job-runs/{id}` | Apply a partial update |
| `POST` | `/api/job-runs/{id}/transition` | Move `status` to a new state |
| `DELETE` | `/api/job-runs/{id}` | Remove a job_run |

Supported list filters: `status`, `trigger`.

## Shipments

One parcel's journey from a warehouse to a doorstep. The row a customer service question is answered from.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/shipments` | List with filters and pagination |
| `POST` | `/api/shipments` | Create a new shipment |
| `GET` | `/api/shipments/{id}` | Fetch one shipment |
| `PATCH` | `/api/shipments/{id}` | Apply a partial update |
| `POST` | `/api/shipments/{id}/transition` | Move `status` to a new state |
| `DELETE` | `/api/shipments/{id}` | Remove a shipment |

Supported list filters: `warehouse_id`, `carrier_id`, `status`, `service_level`.

## Packages

A physical box inside a shipment, with the dimensions the carrier bills on.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/packages` | List with filters and pagination |
| `POST` | `/api/packages` | Create a new package |
| `GET` | `/api/packages/{id}` | Fetch one package |
| `PATCH` | `/api/packages/{id}` | Apply a partial update |
| `POST` | `/api/packages/{id}/transition` | Move `status` to a new state |
| `DELETE` | `/api/packages/{id}` | Remove a package |

Supported list filters: `shipment_id`, `status`.

## Pick Tasks

Work handed to the floor. Short picks are a state, not an exception thrown away in a log.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/pick-tasks` | List with filters and pagination |
| `POST` | `/api/pick-tasks` | Create a new pick_task |
| `GET` | `/api/pick-tasks/{id}` | Fetch one pick_task |
| `PATCH` | `/api/pick-tasks/{id}` | Apply a partial update |
| `POST` | `/api/pick-tasks/{id}/transition` | Move `status` to a new state |
| `DELETE` | `/api/pick-tasks/{id}` | Remove a pick_task |

Supported list filters: `shipment_id`, `warehouse_id`, `status`, `priority`.

## Rate Quotes

A price a carrier gave for a shipment, kept with its expiry so a stale quote cannot be booked against.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/rate-quotes` | List with filters and pagination |
| `POST` | `/api/rate-quotes` | Create a new rate_quote |
| `GET` | `/api/rate-quotes/{id}` | Fetch one rate_quote |
| `PATCH` | `/api/rate-quotes/{id}` | Apply a partial update |
| `POST` | `/api/rate-quotes/{id}/transition` | Move `status` to a new state |
| `DELETE` | `/api/rate-quotes/{id}` | Remove a rate_quote |

Supported list filters: `shipment_id`, `carrier_id`, `status`.

## Returns

A parcel coming back, tracked through inspection so a refund is issued against a decision rather than a promise.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/returns` | List with filters and pagination |
| `POST` | `/api/returns` | Create a new return |
| `GET` | `/api/returns/{id}` | Fetch one return |
| `PATCH` | `/api/returns/{id}` | Apply a partial update |
| `POST` | `/api/returns/{id}/transition` | Move `status` to a new state |
| `DELETE` | `/api/returns/{id}` | Remove a return |

Supported list filters: `shipment_id`, `status`, `reason`.

## Notifications

A message sent to a customer about their parcel, retried under a bounded policy and never silently dropped.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/notifications` | List with filters and pagination |
| `POST` | `/api/notifications` | Create a new notification |
| `GET` | `/api/notifications/{id}` | Fetch one notification |
| `PATCH` | `/api/notifications/{id}` | Apply a partial update |
| `POST` | `/api/notifications/{id}/transition` | Move `status` to a new state |
| `DELETE` | `/api/notifications/{id}` | Remove a notification |

Supported list filters: `shipment_id`, `channel`, `status`.

## Outbound Webhooks

A fulfilment event pushed to an integration partner, with a retry budget that is spent rather than looped forever.

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/outbound-webhooks` | List with filters and pagination |
| `POST` | `/api/outbound-webhooks` | Create a new outbound_webhook |
| `GET` | `/api/outbound-webhooks/{id}` | Fetch one outbound_webhook |
| `PATCH` | `/api/outbound-webhooks/{id}` | Apply a partial update |
| `POST` | `/api/outbound-webhooks/{id}/transition` | Move `status` to a new state |
| `DELETE` | `/api/outbound-webhooks/{id}` | Remove a outbound_webhook |

Supported list filters: `shipment_id`, `status`.
