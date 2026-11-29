# Security and operations

## Access model

This is a single-writer poetry site. Public poems are intentionally readable by everyone. Visitors can submit notes, but the notes are not publicly readable; `/api/messages` returns them only to a signed-in writer. The editor URL is not a security boundary. Every write is checked by the API.

The site does not have visitor accounts or per-visitor workspaces. If that changes, add an identity provider and store an authenticated owner ID on every private record before exposing user-specific reads or writes.

## Required secrets

Configure these in Vercel Project Settings → Environment Variables for Production and Preview, and in a local `.env.local` file when using `vercel dev`:

| Variable | Purpose |
| --- | --- |
| `MONGODB_URI` | MongoDB connection string for the `poetry_site` database. Use a database user scoped to this database with only the permissions this app needs. |
| `WRITER_SECRET` | Random writer sign-in key, at least 32 bytes. |
| `SESSION_SECRET` | Separate random key, at least 32 bytes, used to sign eight-hour writer sessions. |

Generate each key separately with `node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`. Do not use a `VITE_` prefix, commit the values, or paste them into source files. `.env.local` is ignored by Git.

If either writer secret is missing or too short, writer login and writes fail closed. Changing `SESSION_SECRET` invalidates existing sessions. Rotate both writer secrets after suspected exposure.

The session cookie is `HttpOnly`, `Secure` on deployed environments, `SameSite=Strict`, restricted to `/api`, and expires after eight hours. Mutations also require a same-origin request. Login and public message submissions are rate-limited in MongoDB with expiring counters.

## Transport and stored data

Vercel issues HTTPS certificates for project deployments. The response headers in `vercel.json` add HSTS, a restrictive Content Security Policy, frame protection, and MIME and referrer protections. MongoDB connections use TLS in production and Preview deployments. Atlas encrypts data at rest by default; field-level encryption is not enabled by this application.

After deployment, verify that the production domain redirects HTTP to HTTPS, the certificate is valid, and the browser reports no mixed content or CSP errors. Do not enable HSTS preload until every subdomain is confirmed to support HTTPS.

## Backup and restore plan

The application cannot enable Atlas backups from its source code. In Atlas, open the production cluster's **Backup** settings and enable Cloud Backup if the cluster tier supports it. A reasonable starting policy is daily snapshots retained for 7 days, weekly snapshots retained for 4 weeks, and monthly snapshots retained for 12 months. Review the plan's price and retention limits before saving it. If the tier supports Continuous Cloud Backup, set a point-in-time recovery window that meets the desired recovery point objective.

Suggested initial targets are an RPO of 24 hours with daily snapshots and an RTO of 4 hours. Record the final policy and a named owner in the Atlas project. Test a restore to a separate cluster at least quarterly; verify the `english_micro`, `hinglish_micro`, `hinglish_shayari`, and `messages` collections and test the app against the restored cluster through a Preview deployment. Never test a restore by overwriting production.

Backups must be enabled in the Atlas account and confirmed there; this repository does not contain Atlas credentials or change the account's backup policy.

## Release checklist

1. Set the three environment variables above in Vercel Production and Preview. Keep local development credentials separate.
2. Confirm the MongoDB database user has only the required database role, Atlas Network Access allows only the deployment's approved egress path, and TLS is on.
3. Confirm the HTTPS certificate and security headers on the production domain after deployment.
4. Confirm Atlas snapshots are completing, then perform a restore drill to a separate cluster.
5. Review Vercel and Atlas access logs and alerts after a release.
