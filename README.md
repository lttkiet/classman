# Classman

A tutoring center workspace for managing learners, classes, sessions, lesson notes, assignments, progress, fees, and staff.

## Stack

- Next.js App Router with TypeScript
- PostgreSQL and Prisma
- Better Auth (email/password, verification, password reset)
- Center-scoped REST API under `/api/v1`

## Getting started

Requires Node.js 20.9+, Docker Desktop, and npm.

```bash
npm install
npm run dev:setup
npm run dev
```

`dev:setup` prepares local environment values, starts PostgreSQL, applies migrations, and seeds a demo center. It is for local development only.

For production, set the required environment variables (see `.env.example`), run `npm run db:deploy`, then start the app with `npm run build && npm start`.

## Access

- Owners and managers manage center records and staff.
- Teachers work with their assigned learners, classes, sessions, and related records.
- Each account belongs to one center, and all data access is scoped to it.
- Learners do not have login accounts in this release.

## API

Resource routes live under `/api/v1`, with authentication at `/api/auth/*`. Responses use a `{ "data": ... }` envelope, and errors use RFC 9457 problem details. The API contract is in [`openapi.yaml`](openapi.yaml).

## Checks

```bash
npm test
npm run lint
npm run build
```

Manual QA guidance is in [`tests/manual-qa.md`](tests/manual-qa.md).
