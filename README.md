# Northstar Ops

A multi-warehouse inventory and procurement platform for distributors. Its current implementation covers workspaces, catalogue management, stock balances, reservations, warehouse transfers and an append-only movement ledger.

## Engineering scope

- NestJS and TypeScript API with a React/Vite operations console.
- Workspace-scoped identity, membership and role authorization.
- Integer-scaled four-decimal stock arithmetic.
- PostgreSQL row locks and transactional stock movements.
- Idempotent stock adjustments and transfer receiving.
- Reservation lifecycle: create, release and consume.
- Transit-location accounting for inter-warehouse transfers.
- SQL constraints, audit events, Docker and GitHub Actions.

## Release gates

The source package has been reconstructed and statically inspected, but its full dependency installation, Prisma Client generation, Prisma migration deployment, semantic type-check, PostgreSQL integration tests and Docker builds have not yet passed in hosted CI. A committed npm lockfile is required before the reproducible install gate can pass. The repository must not be described as production-ready, deployed or security-audited until those checks have completed.

## Stack

Node.js 24.15+, NestJS 12, TypeScript 5.9, Prisma ORM 7, React 19, Vite 8 and PostgreSQL 18.

Prisma 7 is intentionally pinned in the source package. Do not upgrade the major version without validating generator, driver-adapter, config and migration compatibility.

## Local setup

Requirements: Node.js 24.15+, npm and Docker Compose.

```bash
cp .env.example .env
npm ci
npm run db:generate
npm run db:deploy
npm run typecheck
npm test
npm run test:integration
npm run build
```

Use a disposable PostgreSQL database for integration tests, never a production database.
