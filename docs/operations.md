# Operations

## Common commands

| Command | What it does |
|---|---|
| `npm install` | Install runtime and development dependencies |
| `npm test` | Run the full suite |
| `npm run lint` | Run the linter over src, test and scripts |
| `npm run check` | Lint then test, the gate a pull request must pass |
| `npm run migrate` | Apply outstanding DDL |
| `npm run routes` | Print the served route table |

## Runtime behaviour

- Configuration is read once at startup; nothing re-reads the environment.
- `/health/live` answers whether the process is up.
- `/health/ready` additionally checks the database and lists modules.
- Every response carries `X-Request-Id`, echoed from the request when supplied.
- Rate limiting is per credential and in-process; it protects one node.
- A 5xx never includes an internal message, only a correlation identifier.

## Failure handling

Errors are classified before they are surfaced. A validation failure
is a client problem and returns 4xx with the offending fields. A
dependency failure is retried where the operation is idempotent and
otherwise surfaced as 503 with a correlation identifier, so an
operator can find the matching structured log entry.
