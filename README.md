# Tracking Journal API (PostgreSQL)

NestJS API backed by PostgreSQL through Prisma. Request validation and API routes are retained from the MongoDB server.

## Docker Compose

From the workspace root, copy `.env.example` to `.env`, set the database credentials, JWT secret, `AI_SERVICE_TOKEN`, `RABBITMQ_USER`, and a strong `RABBITMQ_PASSWORD`, then start the stack. `AI_SERVICE_TOKEN` must be a random secret of at least 32 bytes and is shared only by the API, worker, and AI service. For the Compose URL, use an alphanumeric RabbitMQ username and password (otherwise URL-encode special characters in the URL). For an existing `.env`, add the required variables without replacing your existing values:

```sh
docker compose up --build
```

The client is available at `http://localhost:5173`, the API at `http://localhost:5001/api`, and RabbitMQ Management at `http://localhost:15672` using the RabbitMQ credentials from `.env`. AMQP and the management interface bind to localhost. PostgreSQL and RabbitMQ use persistent volumes. The API synchronizes its persistent `api_node_modules` volume with `package-lock.json` using `npm ci`, generates the Prisma client, and applies migrations when it starts. The `smart-worker` has separate dependency and build volumes and starts after the API and RabbitMQ are healthy. Its build output lives inside the build volume, so Nest can clean the output directory on restart without removing a volume mount.

## Amvera

Deploy the workspace root using `amvera.yaml` and `Dockerfile.amvera`. The multi-stage build compiles the Vite client, copies its `dist` into the server's `public` directory, and runs a single NestJS container on port `5000`. NestJS serves the frontend and its SPA routes alongside `/api`. Without `public/index.html`, the server remains API-only for local development; Docker Compose still runs separate client and API containers.

Configure these runtime environment variables in Amvera:

- `DATABASE_URL`: the production PostgreSQL connection URL, reachable from the container.
- `trackingApp_jwtPrivateKey`: a random secret of at least 32 bytes.
- `AI_SERVICE_TOKEN`: the same random secret of at least 32 bytes configured on the separately deployed AI service.
- `GOOGLE_CLIENT_ID`: the public Google OAuth web client ID when Google login is used.

The startup command applies committed Prisma migrations before starting the API. Amvera mounts persistent storage at `/data`; uploaded files use `/data/uploads`.

The frontend API URL is `/api` at build time, so it uses the same origin as the deployed server. Before initializing Google Identity Services, the login page fetches the public client ID from `GET /api/auth/google/config`. Login, registration, Google authentication, and logout use `/api/auth/*`; user management endpoints remain under `/api/users/*`. The server reads `GOOGLE_CLIENT_ID` and uses the same value to verify Google ID tokens. No frontend Google environment variable or Google Docker build argument is needed. Restart the server after changing the value; the frontend does not need rebuilding. Register the deployed origin in the Google OAuth client settings.

To check the deployment image locally from the workspace root:

```sh
docker build -f Dockerfile.amvera -t tracking-journal-amvera .
```

For Google login, set `GOOGLE_CLIENT_ID` on the running server container. Local `.env` files, dependencies, build output, and uploads are excluded from the root Docker build context.

## Manual Setup

1. Install dependencies with `npm install`.
2. Configure `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME`, and `DB_SCHEMA`. Docker Compose combines these values into `DATABASE_URL` for both Prisma and the API.
3. Create/update the database schema with `npm run db:migrate`.
4. Start the API with `npm run start:dev`. `AI_SERVICE_TOKEN` is required at startup and must match the AI service secret. To use RabbitMQ, set the same `RABBITMQ_URL` for the API and worker, build with `npm run build`, and start the worker in a separate terminal with `npm run start:worker`. Without `RABBITMQ_URL`, the API uses the original in-process SMART generation.

The API listens on port `5000` by default and uses the `/api` prefix. Set `PORT`, `DATABASE_POOL_MAX`, `trackingApp_jwtPrivateKey`, `AI_SERVICE_TOKEN`, `GOOGLE_CLIENT_ID`, `UPLOADS_DIR`, or a comma-separated `CORS_ORIGINS` list for the deployed frontend origins. Uploaded images are served through expiring signed URLs under `/api/uploads`; the former unauthenticated `/uploads` static mount is disabled. Keep `UPLOADS_DIR` outside the public directory. Each API instance defaults to at most 10 PostgreSQL connections; size this against the database connection budget before scaling replicas. Local development allows `http://localhost:5173` and `http://127.0.0.1:5173` by default.

For manual local Google sign-in, set `GOOGLE_CLIENT_ID=your-google-web-client-id.apps.googleusercontent.com` in the server directory's `.env`, set `VITE_API_URL=http://localhost:5000/api` in the client's `.env`, and allow `http://localhost:5173` in the OAuth client's Authorized JavaScript origins. With Docker Compose, set `GOOGLE_CLIENT_ID` only in the workspace root `.env`; Compose passes it to the API. The old `trackingApp_googleClientId` and `VITE_GOOGLE_CLIENT_ID` settings are no longer used. The configuration endpoint is public and returns HTTP 503 when Google login is not configured; email/password login remains available. Do not put a Client Secret in frontend settings or this endpoint.

## Prisma commands

- `npm run db:generate` regenerates Prisma Client after schema changes.
- `npm run db:migrate` creates and applies a development migration.
- `npm run db:deploy` applies committed migrations in deployment environments.
- Before deploying the password hardening to a database that may contain legacy plaintext passwords, run `npm run db:hash-legacy-passwords` once with the production `DATABASE_URL`. It reports only the number of updated accounts and does not print credentials.

The schema is in `prisma/schema.prisma`; the datasource URL for Prisma CLI is in `prisma.config.ts`, and the Nest runtime connects through Prisma's PostgreSQL driver adapter. Flexible journal/page payloads use PostgreSQL `JSONB` fields. Existing MongoDB records are not imported by these schema migrations and need a separate data-transfer step if they must be retained.

## Public pricing

The public page `/pricing` obtains its catalog from unauthenticated
`GET /api/pricing`. The token price uses the most recently updated
service-wide AI Here pricing rule for the fixed guest role; it is unavailable
if that rule is missing or invalid. Text prices are the provider's input and
output credit rates per million model tokens. Image tariffs are synchronized
into `billing_models` as `entityType=image`, with RUB-per-image snapshots; the
public API converts them to provider credits. If an existing installation has
no image models, startup requests a fresh catalog sync even when the previous
sync is recent. A failed sync leaves the last stored catalog in place.

## Public legal information

The offer and contact details on `/pricing` load from unauthenticated
`GET /api/legal-information`. Set the `PUBLIC_LEGAL_*` variables in
`.env.example` on the API server: operator name, tax and registration numbers,
address, support email, service name, payment provider, minimum top-up in
rubles, privacy policy URL, pricing URL and AI provider. The URLs must be
absolute HTTP(S) URLs or paths beginning with `/`. Missing values are shown as
not specified. These variables are public: never put credentials or other
secrets in them.

For Docker Compose, set the same variables in the root `.env` and recreate
the API container after changing them. For a manually run server, restart the
API after editing its `.env` or environment. Existing open pages check for
updated legal information every 10 seconds; no frontend rebuild is needed.

## Roles and permissions

`GET /api/role-access` returns the authenticated user's current `read` and
`write` access to the roles and permissions catalog. Every request to
`/api/roles-permissions/*` checks the user's assigned role in the database:
GET requires `roles-permissions / /roles-permissions / read`, and mutations
require `roles-permissions / /roles-permissions / write`. Other application
routes retain their existing authentication and ownership checks.

The migration creates these permissions and assigns both to the owner role. It does
not grant them to `guest`; existing assignments to other roles are preserved.
The users page is available to accounts with `users / /users / read`. Updating
users and assigning their roles requires `users / /users / write`. Owners receive
both permissions in the user-session migration; guest access remains unchanged.
Session history records the device/browser, IP address, login time, and latest
activity. Sessions are paginated as the list is scrolled, and user online status
uses activity within the last five minutes. Removing or changing permissions can
lock administrators out; restore an assignment directly in the database if
needed. Apply migrations before deploying the client.
System roles use fixed CUIDs. The role ID migration updates existing user and
permission assignments through cascading foreign keys, and updates the default
role for new users. Apply the migration and regenerate Prisma Client before
starting the updated API; existing databases must contain the original
`owner` and `guest` role IDs and the replacement IDs must be unused.
The isolated migration test uses temporary tables and runs when
`ROLE_ID_MIGRATION_TEST_DATABASE_URL` points to a PostgreSQL test database:
`npm test -- src/roles-permissions/system-role-ids.integration.spec.ts`.
Client access checks can be exercised with the Vite dev server running:

```js
await (await import('/src/components/RolesPermissions.browser.test.tsx')).runRolesPermissionsTests();
```

## AI Here pricing editor

The billing page requires the `billing-monitor` view permission; billing data
and role names require `read`, and synchronization or rule updates require
both `read` and `write`. The owner receives these permissions through migration.

The editor uses the latest AI Here output-token catalog price, converted from
per million to per 1,000 tokens. Each model and optional role can have a fixed
sale price, ceiling, payment fee, and 4% or 6% tax. A role without its own
rule displays the model's common rule. Older margin rules remain unchanged until
explicitly replaced; they cannot be converted to fixed prices automatically.
Calculations are estimates, and the saved rules do not yet affect user charges.
The AI adapter reads the documented AI Here `/balance` and `/stats/usage`
endpoints. Usage is an aggregate for the provider's 30-day UTC date range,
including daily totals, not a transaction history. The last successful aggregate
and balance are retained when a later request fails; the card shows their
individual update times and reports partial synchronization errors. Price changes
compare each current snapshot to the latest snapshot at least seven days older;
they are unavailable until such a snapshot exists.
Image-related tariff entries come separately from the public AI Here
`/prices/catalog` endpoint. They include variants and related operations, so
their count is not a model count and their amounts must not be interpreted as
token prices or uniformly as prices per image. The last successful image
catalog is retained if its synchronization fails. The token pricing editor
continues to apply only to chat models.

Apply migrations and regenerate Prisma Client before starting the updated API.
With the Vite server running, the editor's isolated browser test uses mock data:

```js
await (await import('/src/components/BillingPriceEditor.browser.test.tsx')).runBillingPriceEditorTests();
```

## Task statuses

Tasks and subtasks use one `status` field: `inProgress` (default), `onHold`, or
`competed`. The migration converts existing `completed` values to `competed`
or `inProgress`. Apply migrations before deploying the updated API and client.
Held items remain visible by default; completed items are hidden. Copying a
task list includes only in-progress items and excludes children of held or
completed tasks.

Task and subtask order is stored as `priority`: new records are inserted first,
and task drag-and-drop persists the full order, including hidden tasks. Existing
records did not have a persisted order; the migration initializes it by ID.

## Goal SMART survey

SMART assessments are stored separately in `smartServeys`, with one or more
records per goal. `GET /api/smart-servey/:goalId` returns the latest survey;
`GET /api/smart-servey/:goalId/history` returns its history in chronological
order. Both require the goal's project to belong to the authenticated user.
The response contains `goal_id`, `createdAt`, and `specific`, `measurable`,
`actionable`, `reasonable`, `timeBound`. Each criterion contains status
(`excellent`, `good`, `needs_improvement`, `poor`, or `not_enough_data`),
nullable score (0–10), confidence (0–1), definition, nullable conclusion,
evidence, missing information and its nullable suggestions array. Specific also
contains `currentNameConclusion`. Status and score are independent.

The migration creates an initial survey for every existing goal, copies
compatible conclusions and suggestions from `goals.smart`, preserves the
complete original JSON in the survey's internal `legacy` field, then drops the
old goal column. Since the old statuses have no equivalent score, migrated
criteria start with `not_enough_data`, score 0 and confidence 0. Take a database
backup before deploying migrations; apply the migration with `npm run db:deploy`
and regenerate Prisma Client with `npm run db:generate`. New goals are created
atomically with an initial survey. `smart` is no longer accepted in goal writes.

Creation, changes to a goal's name or deadline, and edits to its goal
description schedule an analysis. UI mode and status changes do not. Jobs are
coalesced for two seconds, and a superseded job cannot overwrite newer results.
`GET /api/smart-servey/:goalId/status` reports `idle`, `pending`, or `failed`,
an error message, whether the latest survey is stale, and its timestamp.
`POST /api/smart-servey/:goalId/generate` starts a new analysis. A failed
analysis never deletes the goal or the last completed survey.

### RabbitMQ worker

When `RABBITMQ_URL` is set, goal creation, relevant edits and regeneration
write an outbox entry in the same PostgreSQL transaction as the job state. The
worker publishes due entries to `smart.analysis` with publisher confirms and
processes them with manual acknowledgements. Entries become eligible after two
seconds; superseded jobs are skipped using `smartJobId`. A job waiting in the
queue is not expired by the AI request timeout. After three failed attempts,
spaced ten seconds apart, the job is marked failed and a message is published
to `smart.analysis.dead`. Malformed messages are also dead-lettered. The
existing generate endpoint starts a fresh job; inspect and acknowledge dead
letters in RabbitMQ Management when investigating failures.

Messages are persistent and both queues are durable. Delivery is at least once:
crashes can cause a message or AI request to be repeated, but the guarded
database transaction prevents a duplicate or obsolete result from being
stored. The outbox retains published rows for deduplication and operational
inspection; monitor its size and plan retention for a production deployment.
The worker reconnects after broker failures. If the broker or worker is down,
the API can still save goals and the outbox waits for the worker. Monitor queue
depth, worker logs and failed jobs; the UI may remain pending while they are
unavailable.

The local Compose configuration enables this mode for both processes. For
Amvera, leave `RABBITMQ_URL` unset to retain the original in-process mode.
Do not set it on the API alone: queue mode also requires a separately deployed
worker, a reachable persistent RabbitMQ, the same database and AI settings, and
the committed migrations. A pending pre-queue job with no outbox entry is marked
failed after the existing timeout when its status is queried. Drain the queue
before switching back to in-process mode.

Without `RABBITMQ_URL`, generation remains in the API process; an interrupted
pending job is marked failed after its timeout and can be retried.

Set `AI_SERVICE_URL` to the private AI service origin and
`AI_REQUEST_TIMEOUT_MS` to a positive per-attempt timeout (default: 100000).
The adapter sends the project name and description, other goals, and the goal's
name, description, deadline, tasks and subtasks to `${AI_SERVICE_URL}/v1/answers`
using `gemini-3-8-flash`, with web search and images disabled. BlockNote exports
only text. The model must return all five criteria as validated JSON; invalid
answers are retried once within an attempt. In queue mode, failures of an
attempt are retried as described above; in in-process mode, HTTP/transport
failures are reported without a retry. The client displays errors, shows progress while a job is pending,
provides a history graph and supports applying or entering a goal name;
other recommendations are informational.

Focused checks: `npm test -- src/goals/goals.service.spec.ts src/smart-servey/smart-servey.service.spec.ts src/smart-servey/smart-queue.worker.spec.ts`.
The optional `smart-queue.integration.spec.ts` requires `SMART_QUEUE_INTEGRATION=1`,
`DATABASE_URL`, `RABBITMQ_URL`, and a fresh `npm run build`; run it only against a disposable migrated
database and a disposable RabbitMQ instance, because it consumes the named
SMART queues and creates and deletes test records.
With the client dev server running, browser checks can be executed in the
browser console (HTTP responses are mocked; no database goals are created):

```js
await (await import('/src/components/SmartSurvey.browser.test.tsx')).runSmartSurveyTests();
await (await import('/src/components/SmartSurvey.browser.test.tsx')).runToastLayoutTests();
await (await import('/src/hooks/useGoals.browser.test.tsx')).runGoalCreationTests();
```

## Checks

- `npm run build`
- `npm test`
- `npm run lint`
