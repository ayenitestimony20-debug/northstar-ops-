# Northstar Ops

A multi-warehouse inventory and procurement platform for small and midsize distributors. It tracks products, physical warehouses, stock adjustments, reservations and inter-warehouse transfers while preserving an append-only movement ledger.

## Current implementation

- Tenant-scoped user authentication with Argon2id password hashes, short-lived bearer access tokens and database-checked membership/role claims.
- Product and warehouse catalogue endpoints and a responsive React operations dashboard.
- Stock balances with on-hand, reserved and available quantities.
- Atomic, idempotent stock adjustments with PostgreSQL row locks, request-hash comparison and a durable response replay.
- Stock reservations, release and consume actions with matching ledger movements, visible in the operations dashboard.
- Warehouse transfers through a dedicated transit location. On dispatch, quantity moves from source to transit; on receipt it moves from transit to destination. Total stock remains represented throughout.
- Append-only stock movements, PostgreSQL balance checks and workspace audit logs.
- Docker Compose for PostgreSQL, API and static web client; GitHub Actions build/test gates.

The checked-in SQL migration is the source of truth for tenant foreign keys, balance checks, partial indexes and the append-only ledger trigger. The Prisma schema maps the tables and columns used by the generated client; use reviewed SQL migrations for database changes and do not use `prisma db push` to modify this database. Stock arithmetic uses integer-scaled four-decimal units before persisting to PostgreSQL `NUMERIC(18,4)`. Application code scopes all operational queries to the authenticated workspace. The API does not accept a client-provided workspace ID as an authorization input.

## Stack and versions

- Node.js 24.15+
- NestJS 12.7.6 / TypeScript 5.9.3
- Prisma ORM 7.10.1 with `@prisma/adapter-pg` and PostgreSQL 18
- React 19.3, Vite 8.4 and TanStack Query
- Argon2id, JWT, class-validator, Swagger/OpenAPI
- Docker Compose and GitHub Actions

Prisma 7 is pinned explicitly because Prisma 8 became the current major on 22 December 2026 and changes the CLI/client layout. This repository uses the documented Prisma 7 generator and PostgreSQL driver adapter; do not remove the exact Prisma pins or rename `prisma7.config.ts` without running the Prisma migration guide.

## Repository layout

```text
apps/api/      NestJS API, Prisma schema, PostgreSQL migrations and integration tests
apps/web/      React/Vite operations console and Nginx reverse proxy
.github/       CI workflow
Dockerfile.api API multi-stage image
```

## Local setup

Requirements: Node.js 24.15+, npm and Docker with the Compose plugin.

1. Copy `.env.example` to `.env` and replace `JWT_ACCESS_SECRET` with a unique random secret of at least 48 characters. Set an owner email and a unique seed password of at least 14 characters only when you intend to seed the demo workspace.
2. Start PostgreSQL: `docker compose up -d postgres`.
3. Install exact locked dependencies and generate Prisma Client: `npm ci && npm run db:generate`.
4. Apply migrations: `npm run db:deploy`.
5. Optional demo data: `npm run db:seed`. This requires explicit `SEED_OWNER_EMAIL` and `SEED_OWNER_PASSWORD`, and refuses to overwrite an existing workspace.
6. Start the API and client: `npm run dev`.

- Web client: http://localhost:5173
- API: http://localhost:4200/api
- OpenAPI docs: http://localhost:4200/api/docs
- Health: http://localhost:4200/api/health

New accounts can be created via `POST /api/auth/register`; this creates a new workspace, owner membership, physical main warehouse and a dedicated in-transit location. Registration and login are rate-limited.

## Platform configuration

`DATABASE_URL` must use a reachable PostgreSQL connection string. In Compose, the API uses service name `postgres`, not `localhost`. `WEB_ORIGIN` must exactly match the trusted browser origin. `JWT_ACCESS_SECRET` must be unique and random; rotate it by invalidating existing access tokens and redeploying. `TRUST_PROXY_HOPS` is intentionally not automatically trusted in the current API; configure it only after a reverse-proxy topology has been reviewed. Keep PostgreSQL private in production and terminate TLS at a trusted ingress.

Production Compose requires `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `DATABASE_URL`, `JWT_ACCESS_SECRET`, `WEB_ORIGIN` and a reviewed `TRUST_PROXY_HOPS` value. Do not use the development credential in production.

## Inventory API

- `POST /api/auth/register`
- `POST /api/auth/login`
- `GET|POST /api/products`
- `GET|POST /api/warehouses`
- `GET /api/inventory/balances`
- `GET /api/inventory/products/:productId/warehouses/:warehouseId/movements`
- `POST /api/inventory/adjustments` — requires `Idempotency-Key`
- `GET /api/inventory/reservations` — recent reservation history
- `POST /api/inventory/reservations` — requires `Idempotency-Key`
- `POST /api/inventory/reservations/:id/release`
- `POST /api/inventory/reservations/:id/consume`
- `GET /api/inventory/transfers` — recent transfer history, including stock currently in transit
- `POST /api/inventory/transfers` — requires `Idempotency-Key`
- `POST /api/inventory/transfers/:id/receive` — repeat receipt requests are idempotent

Stock adjustment quantity signs are explicit: receipts must be positive, issues negative, and count corrections may be positive or negative. An issue or count correction cannot reduce on-hand below already reserved stock. Every stock-changing operation updates the balance and appends its ledger record in the same transaction. Reuse an idempotency key only for a retry of the exact same request; reuse for a different payload returns `409`.

## Verification

```sh
npm run db:generate
npm run db:deploy
npm run typecheck
npm test
npm run test:web
npm run test:integration
npm run build
```

The integration test requires a dedicated disposable PostgreSQL database. The CI workflow provisions its own PostgreSQL service. Never point integration tests at a production database.

The web workspace also has a dependency-free Node test suite for product search and inventory summary calculations. It verifies case-insensitive search, empty-query behaviour, exclusion of the in-transit warehouse from physical on-hand totals, low-stock calculations, malformed numeric values and empty API result sets.

## Honest release status

This is a portfolio implementation, not a hosted commercial service. The complete application source and reproducible `package-lock.json` are now committed to the public repository. On 28 December 2026, the hosted source-restoration workflow successfully installed dependencies, generated Prisma Client, applied migrations to PostgreSQL 18, passed API/web TypeScript checks, unit/API tests and PostgreSQL integration tests, built both production applications, and built both Docker images. A dependency-refresh workflow subsequently regenerated and committed the lockfile with patched transitive dependencies. Its run passed `npm audit --audit-level=high`, Prisma generation/migrations, API and web type checks, unit/API tests, PostgreSQL integration tests, production builds and both Docker image builds. The ordinary CI and security workflows are being rerun against the resulting `main` commit. This project has not been publicly deployed, load-tested or independently penetration-tested.

Outstanding before a production claim: supplier purchase-order creation and partial receipt screens/API, role-management UI, stocktake workflow, distributed throttling, refresh-session rotation, structured telemetry, backup/restore drill, load testing and independent security testing. The first source release focuses on reliable warehouse balances, reservations and transfers rather than claiming every planned module is complete.
