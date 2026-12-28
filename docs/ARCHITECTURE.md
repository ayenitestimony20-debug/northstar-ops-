# Architecture and data-integrity decisions

## Trust boundaries

The access token identifies the user, workspace and membership. `AuthGuard` reloads the membership from PostgreSQL on every authenticated request and takes the current role from the database, so a removed/suspended membership or role change is applied without waiting for token expiry. Controllers never accept workspace IDs from the caller.

## Inventory source of truth

`stock_balances` is the current projection. `stock_movements` is the immutable event ledger. Every write transaction changes the projection and appends its movement(s) before commit. The database rejects negative on-hand quantities and reservations greater than on-hand. Database triggers reject UPDATE, DELETE and TRUNCATE against movement rows. Application roles should not own the table or have trigger-disabling privileges.

## Concurrency

Balance-changing operations acquire `SELECT ... FOR UPDATE` locks on the affected balance row(s). Unique tenant-product-location keys prevent duplicate balance rows. Transfers lock source and transit/destination rows within one serializable transaction. Idempotency rows are claimed first; the `(workspace_id, idempotency_key)` unique constraint serializes duplicate submissions, and `request_hash` rejects a different payload under the same key.

## Transit accounting

Each workspace receives exactly one system transit warehouse. Dispatch subtracts from the source and adds to transit; receive subtracts from transit and adds to destination. The two sides commit together. While a transfer is moving, its quantity is still visible in aggregate on-hand stock at the transit location.

## Known boundary

The Prisma schema describes the generated client models, while the checked-in SQL migration contains additional composite foreign keys, check constraints, indexes and the immutable-ledger trigger. Any future Prisma migration must preserve these SQL safeguards; do not replace the migration with a schema push.
