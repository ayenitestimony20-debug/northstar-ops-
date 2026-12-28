# Security notes

- Password storage uses Argon2id with an explicit memory/time configuration.
- Access tokens are short-lived. Membership and current role are reloaded from PostgreSQL on every request.
- Registration and login are throttled. Production needs a shared throttle store before running multiple API replicas.
- All tenant-owned inventory queries include the workspace ID from the authenticated membership.
- Product and warehouse relationships use tenant composite foreign keys.
- Balance rows enforce non-negative stock and reserved <= on-hand in PostgreSQL.
- Movement history is append-only at the database level; triggers reject UPDATE, DELETE and TRUNCATE.
- Stock updates, idempotency responses, movements and audit events are committed in one database transaction.
- Secrets are supplied through environment/secret management, not committed `.env` files.

The current release uses bearer tokens held in browser session storage; this is not equivalent to an HttpOnly refresh-session design. Do not expose the admin interface on a public internet origin until session/refresh rotation, MFA policy, distributed rate limiting, CSP, deployment egress and security testing have been reviewed.
