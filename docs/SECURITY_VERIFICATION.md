# Security verification record

This is a control review, not a penetration-test report or a claim of OWASP ASVS compliance. It uses OWASP ASVS 5.0 and the OWASP API Security Top 10 (2023) as review references.

## Implemented controls

| Area | Control in source | Current evidence / limitation |
|---|---|---|
| Authentication | Argon2id password hashing; short-lived JWT; membership and role loaded from the database | Source review and domain/unit tests; full API integration suite has not yet run in this environment |
| Tenant authorization | Workspace ID is obtained from authenticated membership, not accepted as an authorization input; operational queries are scoped to workspace | Integration test source includes tenant isolation; not yet executed against PostgreSQL |
| Function authorization | OWNER / ADMIN / MANAGER / OPERATOR / VIEWER role guards | Controllers and guards implemented; role-management UI is not complete |
| Inventory integrity | Serializable transactions, row locks, non-negative stock and reserved<=on-hand DB checks | PostgreSQL migration and integration tests are defined; not run in current environment |
| Idempotency | Workspace-scoped idempotency key plus canonical request hash and persisted response | Four dependency-free domain tests passed; full API idempotency integration not run |
| Ledger protection | Stock movement trigger rejects UPDATE, DELETE and TRUNCATE | Defined in PostgreSQL migration; requires live database test |
| Source analysis | CodeQL, npm audit and Gitleaks workflows added | First hosted scan run and triage pending |

## OWASP API risk mapping

- API1 Broken Object Level Authorization: workspace scoping is implemented; a PostgreSQL-backed tenant isolation suite is defined but not yet run.
- API2 Broken Authentication: Argon2id, short-lived JWTs, login throttling and database membership checks are implemented. Refresh-token rotation and account recovery are not.
- API3 Broken Object Property Level Authorization: typed DTOs and allow-listed fields reduce mass assignment; complete property-level test coverage remains.
- API4 Unrestricted Resource Consumption: login/registration throttles exist at the API boundary; distributed quotas and abuse monitoring remain.
- API5 Broken Function Level Authorization: role guards protect inventory mutations; role-management UI is incomplete.
- API6 Sensitive Business Flows: idempotency and state constraints protect stock mutations; anomaly detection and workflow quotas are not included.
- API8 Security Misconfiguration: environment validation, CORS allow-list, trusted-proxy configuration and private database networking are present; deployment configuration still requires review.
- API9 Improper Inventory Management: OpenAPI routes and source docs are provided; a formal asset/API retirement process is not included.

## Remaining before stronger claims

Create and commit a reproducible npm lockfile; execute full CI and PostgreSQL integration tests; review CodeQL/npm audit/Gitleaks findings; add PostgreSQL security regression cases for cross-tenant identifiers; complete supplier, role-management and stocktake workflows as needed; test backup/restore and deployment hardening; and run independent DAST/pentest before making production assurance claims.
