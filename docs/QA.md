# QA matrix

The integration test in `apps/api/test/integration/inventory.integration.test.ts` exercises the service layer against a real PostgreSQL database. It is enabled only when `RUN_DB_TESTS=1` is set. Run it only against a dedicated disposable test database; it intentionally leaves its uniquely named tenant data behind because the stock ledger is append-only and workspace hard deletion is restricted. GitHub Actions provisions a fresh database for each run.

| Area | Automated coverage | Expected behaviour |
|---|---|---|
| Tenant isolation | Foreign workspace attempts to adjust a product | 404; transaction rolls back and no stock is changed |
| Idempotency | Repeat same adjustment/transfer key and payload | Original response replayed; no second movement |
| Idempotency | Reuse key with changed payload | 409; no stock changes |
| Concurrent reservation | Two overlapping reservations against insufficient combined stock | One succeeds and one conflicts; reserved stock never exceeds on-hand |
| Reserved stock | Issue would reduce on-hand below reserved | 409; balance and ledger remain unchanged |
| Transfer dispatch | Source stock moved to transit | Source decreases and transit increases by the same quantity |
| Transfer receipt | In-transit transfer received | Transit decreases and destination increases by the same quantity |
| Double receive | Receive an already received transfer | Idempotent replay; no duplicate movement |
| Decimal arithmetic | Four-decimal quantities | Integer-scaled arithmetic avoids floating-point drift and rejects NUMERIC(18,4) overflow |
| Ledger integrity | Update/delete/truncate movement history | Database triggers reject all three mutation paths |
| Database constraints | Reserved quantity exceeds on-hand | PostgreSQL check constraint rejects write |
| Platform | Build both containers and apply migration to clean PostgreSQL | CI gate must pass before release claim |

## Manual release gates still required

- Browser checks at 360 px, 390 px, tablet and desktop widths.
- Keyboard-only navigation and focus visibility, error announcements, zoom and reduced-motion review.
- Full purchasing workflow tests once supplier, purchase-order and partial goods-receipt APIs/screens are implemented.
- Backup/restore drill, load test, production egress review and independent security assessment.

The container used for the current source inspection has Node 22.16 and no Docker or PostgreSQL binaries. Therefore runtime, Prisma generation, full typecheck/build and live DB tests have not been claimed as executed here.

