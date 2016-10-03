# Contributing

## Before opening a pull request

1. `npm run check` must pass with no warnings.
2. New behaviour needs a test that fails without the change.
3. Business rules belong in the service layer, never in transport code.
4. Any new error condition needs a stable machine readable code.

## Review checklist

- Does the change keep the dependency direction pointing downward?
- Are state transitions expressed through the state machine helper
  rather than by assigning the field directly?
- Are failure paths covered, not just the happy path?
- Is the log output still parseable, with no interpolated user input
  in the message body?

## Commit style

One layer per commit. A module lands as a sequence of small reviewable
steps -- model, schema, repository, service, routes, tests -- rather than
as a single large drop.
