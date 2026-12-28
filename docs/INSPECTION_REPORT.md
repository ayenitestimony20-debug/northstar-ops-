# Project 02 inspection report — Northstar Ops

**Inspection date:** 25 December 2026  
**Scope:** Inventory service, tenant boundaries, database migration, UI flows, Docker Compose, Dockerfiles, environment configuration and CI.

## Inventory findings and changes

- Stock balances are treated as a projection; immutable `stock_movements` rows are the audit ledger. Balance updates and movement rows are written in the same transaction.
- PostgreSQL rejects negative on-hand stock and reserved stock above on-hand. Tenant composite foreign keys prevent cross-workspace product/warehouse relationships.
- Inventory quantities use integer-scaled four-decimal arithmetic in service calculations, then persist as `NUMERIC(18,4)`. Input precision errors map to HTTP 400; projected balance overflow maps to a controlled conflict.
- Adjustments, reservations and dispatches claim workspace-scoped idempotency keys with request hashes. A key reused for a different payload returns a conflict.
- Balance-changing operations use row locks and serializable transactions with bounded retries for serialization/deadlock failures.
- Reservation create/release/consume paths update reserved/on-hand projections, append movements and write audit events in a transaction. The React console exposes the reservation lifecycle.
- Transfer dispatch moves stock from a physical warehouse to the workspace transit ledger location. Receipt moves the same quantity to the destination. The transit location is excluded from physical warehouse selectors and low-stock alerts.
- The movement ledger has database triggers rejecting UPDATE, DELETE and TRUNCATE. The PostgreSQL integration suite includes a TRUNCATE rejection check.

## Platform configuration findings and changes

- API runtime now applies Prisma migrations before starting the server. The Docker build generates the Prisma client before TypeScript compilation.
- PostgreSQL 18 persistent data uses `/var/lib/postgresql`, not the pre-18 `/var/lib/postgresql/data` target; both Compose files use the PostgreSQL 18 path.
- Prisma 7's config is explicit, and the node-postgres adapter receives a standard PostgreSQL connection string without a Prisma-only `schema` query parameter.
- Production Compose keeps PostgreSQL on a private Docker network and does not publish its port. Secrets and the browser origin are required environment values.
- The example environment contains placeholders/development values only. It is not suitable for production.

## Checks run in this environment

| Check | Result | Notes |
|---|---|---|
| TypeScript/TSX syntax transpilation | PASS | 36 source files; zero syntax diagnostics using the globally installed TypeScript transpiler. |
| Inventory domain unit tests | PASS | 4 tests executed after transpiling the two dependency-free utility modules and test file. Covers stable idempotency hashing and decimal quantity precision/range. |
| JSON manifest parsing | PASS | 7 JSON files parsed. |
| YAML configuration parsing | PASS | GitHub Actions and both Compose files parsed with PyYAML. |
| Full dependency installation | BLOCKED | npm registry DNS unavailable in this container; there is no dependency lockfile. |
| Prisma client generation / schema validation | NOT RUN | Prisma packages are not installed. |
| Full API + web semantic type-check and production build | NOT RUN | Dependencies are unavailable; syntax transpilation is not a substitute. |
| Docker image builds | NOT RUN | Docker CLI/daemon is unavailable in this container. |
| PostgreSQL migration and live inventory integration suite | NOT RUN | No PostgreSQL server/client is available in this container. CI is configured to run it with a disposable PostgreSQL 18 service. |
| Browser/responsive and accessibility checks | NOT RUN | Requires a running application/browser session. |

## Remaining implementation/release gaps

- Supplier, purchase-order and partial goods-receipt tables exist in the initial database migration, but their user-facing API and dashboard workflows are not implemented.
- Role management, stocktake workflow, session/refresh rotation, distributed rate limiting, structured telemetry, backup/restore, load testing and independent security testing remain outstanding.
- No public deployment has been made. Do not describe this project as production-ready or CI-verified until the connected CI workflow completes successfully.
