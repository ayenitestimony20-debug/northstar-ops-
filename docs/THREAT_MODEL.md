# Threat model — Northstar Ops

## Assets and trust boundaries

Assets: tenant identity, user credentials, product/warehouse data, stock quantities, reservations, transfer state, movement ledger and audit trail. Trust boundaries: browser to API; API to PostgreSQL; tenant member to another tenant's records; API/worker to environment secrets; application to Docker network.

## STRIDE-oriented review

| Threat | Example | Current mitigation | Residual risk |
|---|---|---|---|
| Spoofing | Forged JWT or stale role claim | Argon2id, short-lived JWT, database membership lookup | Refresh-token rotation/MFA not implemented |
| Tampering | Duplicate or altered stock command | Canonical request hash, idempotency conflict, serializable transaction and balance constraints | Full DB integration suite pending |
| Repudiation | Disputed stock movement | Append-only movement ledger and workspace audit events | Backup/retention and external audit export not implemented |
| Information disclosure | User reads another workspace's product or balance | Workspace derived from database-checked membership and tenant-scoped queries | Run full cross-tenant negative tests against PostgreSQL |
| Denial of service | Login/register abuse or request flood | API throttles for selected auth endpoints | Distributed throttling and abuse telemetry incomplete |
| Elevation of privilege | Operator invokes owner-only stock operation | Explicit role guards and DTO validation | Role management UI and full endpoint permission matrix incomplete |

The current package is a build-targeted source release. Database-level protections are defined in SQL migrations, but no live PostgreSQL run is claimed until CI completes.
