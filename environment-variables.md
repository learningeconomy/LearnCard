# Environment Variables from Infisical

This monorepo uses [Infisical](https://infisical.com) to manage shared environment variables. A script generates `.env` files for each service/app from the Infisical "LearnCard" project.

## Backend configuration model

lca-api, brain-service and learn-cloud-service all use the shared
`@learncard/service-config` package. Each service checks its non-secret per-stage
config into `config/config.<stage>.json` and reads private values from an AWS
Secrets Manager runtime bundle (Lambda) or local env. Precedence, lowest to highest:

| Priority | Source                             | Purpose                                   |
| -------- | ---------------------------------- | ----------------------------------------- |
| 1        | Zod schema defaults                | Safe defaults                             |
| 2        | `config/config.json`               | Checked-in service defaults               |
| 3        | `config/config.<stage>.json`       | Checked-in `dev` / `production` overrides |
| 4        | AWS Secrets Manager runtime bundle | Private values; Lambda only               |
| 5        | Real environment variables         | Explicit deployment or local overrides    |

Stage files and bundles are flat JSON objects of `ENV_NAME` → string. JSON files
are imported statically into the build; configuration is merged into `process.env`
before the validating environment module or application is imported.

Empty strings count as **unset** and do not override a lower layer; only
non-empty values take effect.

### Stage selection

The active stage is chosen in order:

1. On Lambda, `LAMBDA_STAGE`.
2. Otherwise, `CONFIG_STAGE`.
3. If neither is set, the stage is **unknown** and only the base
   `config/config.json` plus schema defaults apply (no per-stage file is loaded).

An unknown or unrecognized stage never falls back to another stage's file — it
uses the base config only.

### Tenant selection

LearnCard and ScoutPass deploy the same three services with the same stage names
(`dev`, `production`), so the stage alone cannot pick a file. `CONFIG_TENANT`
names the product (default `learncard`):

| `CONFIG_TENANT`     | Stage file                          |
| ------------------- | ----------------------------------- |
| `learncard` / unset | `config/config.<stage>.json`        |
| `scouts`            | `config/config.scouts.<stage>.json` |

The deploy workflow bakes it into every function from the matrix leg's `tenant`
(ScoutPass legs set `scouts`). A named tenant **fails closed**: a missing
`config.<tenant>.<stage>.json` stops startup instead of loading LearnCard's or the
base settings. ScoutPass files were generated from the live ScoutPass Lambdas;
ScoutPass production enables `SA_SEED_ENCRYPT_WRITES=true` and keeps
`SA_SEED_ALLOW_LEGACY_READ=true` until its seed migration is confirmed complete.
To add a tenant, add its stage files to each service and register them in
`src/config/stageConfig.ts`.

### What belongs where

| Kind                              | Lives in                                                  |
| --------------------------------- | --------------------------------------------------------- |
| Non-secret per-stage config       | `config/config.json` / `config.<stage>.json` (checked in) |
| Credentials, tokens, signing keys | Runtime AWS secrets bundle (Lambda) or local env          |
| Authorization allowlists          | Runtime AWS secrets bundle (not stage files)              |
| Internal service endpoints        | Runtime AWS secrets bundle (not stage files)              |

Stage files are committed and world-readable in the repo. Treat anything you
would not publish as a secret and keep it out of them.

### GitHub Actions automation credentials

The runtime bundles above contain values consumed by deployed services. CI-only
GitHub credentials remain GitHub Actions secrets. For example, generated SDK PRs
reuse the repository's existing `E2E_RUNNER_APP_ID` and `E2E_RUNNER_PRIVATE_KEY`,
also used by release-PR automation. The Deploy workflow explicitly passes those
two secrets to the SDK workflow, which mints a short-lived, repository-scoped App
token for PR writes. They do not belong in a service runtime bundle or generated
client. Changing this workflow wiring does not require adding or rotating a
deployed-service secret.

### lca-api escrow settings

| Setting                                                                                                                                                | Source                                                       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------ |
| `ESCROW_RELAY_URL`, `ESCROW_RELAY_AUTH_TOKEN`, `ESCROW_ENCLAVE_SOFTWARE_PRIVATE_KEYS_JSON`, `ESCROW_ENCLAVE_REMOTE_URL`, `ESCROW_ENCLAVE_REMOTE_TOKEN` | Runtime bundle (GitHub fallback only without a bundle)       |
| `ESCROW_ENCLAVE_MODE`, `ESCROW_RELEASE_KILL_SWITCH`                                                                                                    | GitHub variables, forwarded in every mode (operator toggles) |
| `ESCROW_ENCLAVE_ACTIVE_KEY_ID`, `ESCROW_HOLD_DURATION_MS`, `ESCROW_HOLD_RESTART_MIN_AGE_MS`, `ESCROW_ENCLAVE_REMOTE_TIMEOUT_MS`                        | `config/config.<stage>.json` (or schema default)             |
| `ESCROW_ENCLAVE_ENDPOINT_SERVICE_NAME`, `ESCROW_ENCLAVE_HOSTNAME`                                                                                      | GitHub variables, deploy time only (PrivateLink resources)   |

Escrow stays off unless `ESCROW_ENCLAVE_MODE` is set. The scheduled
`escrowHoldReminders` / `escrowBlobRewrap` jobs use the API function environment
and the default role's scoped bundle-read grant. Run any escrow-enabled stage in
bundle mode: remote escrow without a bundle leaves almost no headroom under
Lambda's 4 KB environment limit. When enabling escrow on a bundle stage, add its
credentials to the bundle; GitHub fallback secrets are ignored there.

### Campaign administration (brain-service)

`CAMPAIGN_ADMIN_PROFILE_IDS` is an optional comma-separated authorization allowlist
of network profile IDs. Configure it in the private runtime secrets bundle (or the
local environment); do not put real administrator IDs in committed stage files.
Whitespace is trimmed. An empty/unset value grants nobody campaign administration.
In non-bundle Lambda deployments it is forwarded like `APP_STORE_ADMIN_PROFILE_IDS`.
No administrators or production campaigns are enabled by this change.

Campaign notification delivery additionally uses:

| Variable                          | Default       | Purpose                                                                                                                     |
| --------------------------------- | ------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `CAMPAIGN_QUEUE_URL`              | unset locally | Serverless injects the `campaign-queue` URL. Missing URL or `IS_OFFLINE=true` uses the awaited, non-durable local fallback. |
| `CAMPAIGN_DISPATCH_PAGE_SIZE`     | `1000`        | Recipients per wave, integer 1–1000.                                                                                        |
| `CAMPAIGN_DISPATCH_DELAY_SECONDS` | `60`          | Delay between full pages, integer 0–900 (SQS maximum).                                                                      |

Put non-secret page-size/delay tuning in the brain-service stage config, or override it in
runtime environment configuration. Empty values use defaults; invalid values fail startup.
The queue uses batch size 1, three retries, a 300-second worker timeout and the inbox VPC.
The notification worker also needs that VPC to recheck eligibility and acknowledge delivery.
Monitor the construct's dead-letter queue; redrive failed jobs or re-dispatch after fixing
the cause. Retried notifications retain their receiver identity.

Deploy lca-api's ANNOUNCEMENT enum **and campaign deduplication support first**, then brain,
then the app integration. Only an explicit admin dispatch sends audience notifications.
See [campaign delivery](services/learn-card-network/brain-service/src/accesslayer/campaign/README.md#notification-delivery-lc-2266)
for retry semantics and the pilot sequence. No rollout is authorized by these changes.

### Campaign email runtime settings (brain-service)

For bundle-enabled deployments, manage both settings below in the **LearnCard Runtime**
Infisical project, folder **`/learncard/brain-service/runtime`**, in **`staging`**
and **`prod`**. ScoutPass uses `/scouts/brain-service/runtime` when campaign email
is enabled there. These are service runtime values, not new GitHub Actions inputs.

| Setting                       | Value / behavior                                                                                                                                                                                                                       |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POSTMARK_BROADCAST_STREAM`   | Postmark broadcast stream ID; defaults to `broadcast`. It is not a secret, but can be managed alongside the email credentials in the runtime bundle. The configured stream must have type Broadcasts.                                  |
| `CAMPAIGN_UNSUBSCRIBE_SECRET` | Dedicated random signing secret of at least 32 bytes. Required for campaign email sends and unsubscribe validation; no default. Generate once per environment (for example, `openssl rand -hex 32`) and keep it stable across deploys. |

Campaign CTA origins are public deployment configuration in `CAMPAIGN_APP_ORIGINS`,
a JSON object mapping tenant IDs to trusted app origins. The checked-in Brain stage
configs provide LearnCard and VetPass production/staging origins and separate
ScoutPass production/staging origins. Local development can use
`CAMPAIGN_APP_ORIGINS={"learncard":"http://localhost:3000"}`. Custom deployments
must supply their own mapping. Missing or invalid origins reject in-app campaign
email preparation before reserving a send. Runtime bundle overrides use the same
JSON string value; GitHub per-key wiring is unnecessary in bundle mode.

The visible unsubscribe footer opens the sending Brain service's anonymous
`/campaigns/unsubscribe/browser` confirmation page. This works for LearnCard,
VetPass and ScoutPass and keeps staging links on staging Brain. The separate
`/campaigns/unsubscribe` endpoint continues to handle provider one-click POSTs.
Version 2 tokens use a durable recipient ID. Old name-based test links are rejected;
send a new test email when checking the updated unsubscribe flow.

Infisical auto-sync writes the folder as a flat JSON string map to
`brain-service/dev/runtime-secrets` for `staging`, or
`brain-service/production/runtime-secrets` for `prod`. LearnCard uses `us-east-1`;
ScoutPass uses `eu-west-1`. Add these keys to the existing folder without replacing
its other credentials, including `POSTMARK_API_KEY`.

The deployment's existing `RUNTIME_SECRETS_ID` selects that bundle. Brain loads
all bundle keys before validating configuration or importing the application;
the API, campaign queue worker, and unsubscribe handler share this bootstrap.
No per-key Serverless passthrough, GitHub secret, or checked-in stage override is
needed for these two settings in bundle mode. Explicit non-empty Lambda environment
values override the bundle, so an old explicit override must be removed if Infisical
should control that value.

After updating Infisical, confirm the sync succeeded and recycle/redeploy the Brain
functions so warm processes reload the bundle. Keep the unsubscribe secret unchanged
unless rotating intentionally: changing it invalidates links in previously sent emails.

Local/Docker development still uses the private Brain `.env`; `env:pull` reads the
separate **LearnCard** project at `/LearnCard/brain-service`, not the **LearnCard Runtime**
sync folder. Configure local values there or in the local `.env` and restart/recreate
Brain. See the service `.env.example` for key names; never commit the signing secret.

A deployment without `RUNTIME_SECRETS_ID` does not read Infisical's AWS bundle.
The existing deploy workflow does not forward `CAMPAIGN_UNSUBSCRIBE_SECRET` from
GitHub; such a legacy stage needs explicit credential wiring before campaign email
can be enabled. Prefer the runtime-bundle setup above. The stream can still use its
`broadcast` default or checked-in non-secret stage config.

## Quick Start

### Lambda runtime bundles

Each service has an optional AWS Secrets Manager bundle named
`<service>/<stage>/runtime-secrets` (`lca-api/<stage>/runtime-secrets`,
`brain-service/<stage>/runtime-secrets`,
`learn-cloud-service/<stage>/runtime-secrets`). Set the deploy environment's GitHub
variable `RUNTIME_SECRETS_ID` to its name or ARN after provisioning it. SecretString
must be a flat JSON object of UPPER_SNAKE_CASE env names to strings, including all
required credentials for that service (for lca-api,
`GOOGLE_APPLICATION_CREDENTIAL` is Firebase JSON serialized as a string, not a
nested object).
The functions load it before configuration validation; non-empty explicit
environment values win and empty strings count as unset. Failed loads stop startup
without exposing values. Rotation requires recycling the functions.

Without the id, Lambda uses the existing GitHub secret fallbacks; keep
those secrets until all stages opt in. Local, Docker, CI and self-hosters keep using
plain env vars. This layer sits above the checked-in
[config stage files](#backend-configuration-model) and below real environment
variables. For how the bundles are kept in sync and the per-stage cutover, see
[Infisical → AWS secrets sync](#infisical--aws-secrets-sync). See
[lca-api guidance](services/learn-card-network/lca-api/AGENTS.md#backend-configuration-model).

The lca-api account upgrade optionally uses archived legacy keys:

| Runtime variable                 | Purpose                                                                                                      |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `LEGACY_KEY_ARCHIVE_ENABLED`     | Enables archived legacy keys used by the account upgrade; defaults to false.                                 |
| `LEGACY_KEY_ARCHIVE_BUCKET`      | Object storage location for the archive; required when enabled.                                              |
| `LEGACY_KEY_ARCHIVE_KMS_KEY_ARN` | KMS key ARN used to decrypt the archive; required when enabled. Its region is used for both storage and KMS. |

Supply the archive storage and KMS values in the deployment environment as well:
`serverless.yml` uses them for a scoped IAM policy, omitted when either is absent.
`serverless.function-env.cjs` forwards all three non-empty values to the API functions
in both runtime-bundle and fallback modes. Runtime-only bundle values do not provision IAM access.
Archive enablement is rejected in offline or E2E authentication-bypass modes.
Archive objects are SSE-KMS encrypted with the archive key, so the policy also lets S3 decrypt on
the API's behalf (`kms:ViaService` S3, scoped to the archive bucket's encryption context).
The policy includes listing on the archive bucket so a missing object returns 404 (no archive)
rather than 403; any other storage or KMS failure returns a generic error and the client falls
back to the legacy provider. A released key is tagged `state=released`; activation tags it
`state=exhausted` for later retention-based cleanup.

```bash
# 1. Install the Infisical CLI (one-time)
#    macOS:
brew install infisical/get-cli/infisical
#    Linux:
curl -1sLf 'https://artifacts.infisical.com/repos/setup.deb.sh' | sudo -E bash && sudo apt-get install infisical
#    Arch Linux (AUR, e.g. with yay):
yay -S infisical-bin

# 2. Log in (one-time, opens browser)
infisical login

# 3. Initialize the project link (one-time, from repo root)
infisical init
#    → Select the "LearnCard" project when prompted
#    → This creates .infisical.json (safe to commit)

# 4. Optionally back up your current .env files
bun run env:backup

# 5. Pull all .env files
bun run env:pull

# 6. Optionally compare the new .env files against the backup
bun run env:compare-backup

# 7. Optionally compare your local .env files against Infisical
bun run env:compare-infisical
```

## Usage

```bash
# Pull dev environment for all services (default)
bun run env:pull

# Pull a specific environment
bun run env:pull --env=staging
bun run env:pull --env=prod

# Pull only one service
bun run env:pull --only=brain
bun run env:pull --only=app

# List available service targets
bun run env:pull --list

# Combine flags
bun run env:pull --env=staging --only=lca-api

# Backup the current .env files before regenerating them
bun run env:backup

# Compare the current .env files against their .env.backup copies
bun run env:compare-backup

# Compare the current .env files against Infisical exports
bun run env:compare-infisical
```

### AI Passport backend

`services/ai-passport-backend` is covered by `env:pull`, but its shared secrets are not in the
"LearnCard" project. They live in the Infisical **secret-management** project
(`d9fdd58f-d499-4644-8cb4-55faf414af68`, `dev` environment, root path). The `ai-passport` target
has that project ID built in, so it ignores `.infisical.json`. You need access to that project and
an `infisical login` session.

```bash
infisical login
bun run env:pull --only=ai-passport
```

This starts from `services/ai-passport-backend/.env.example` (or your existing `.env`) and writes
`services/ai-passport-backend/.env`. Only keys declared in `.env.example`, including commented-out
ones such as `AWS_BEARER_TOKEN_BEDROCK` and `CAREER_ONE_STOP_CONFIG`, are copied from Infisical, and
blank Infisical values are skipped. Unrelated secrets in the shared project never reach the file.
If `CAREER_ONE_STOP_CONFIG` is absent but `CAREER_ONE_STOP_USER_ID` and `CAREER_ONE_STOP_API_KEY`
are both set, the script writes `CAREER_ONE_STOP_CONFIG` as `USER_ID:API_KEY`. The backend only
reads the combined variable. If Infisical has neither the combined key nor both parts, the script
clears the `.env.example` placeholder (`CAREER_ONE_STOP_CONFIG=CAREER_ONE_STOP_CONFIG`) so the
backend starts with CareerOneStop unconfigured instead of throwing at startup. A valid
`USER_ID:API_KEY` you set by hand is kept.
The container-only `AI_PRIVACY_PYTHON` and `AI_PRIVACY_ASSET_DIR` paths (`/opt/ai-privacy/...`, set by
the Docker image) are never copied from Infisical or `.env.example`. A host override already in your
`.env` is kept on the next pull. Prefer `.env.local` for host overrides; the backend README explains the
Python and Tesseract setup that file extraction needs on a host.
Local Bedrock setup stays a single variable (`AWS_BEARER_TOKEN_BEDROCK`): no MFA and no AWS profile.
`bun run env:pull` without `--only` also pulls this target, so run `infisical login` first or use
`--only` to pull a single service. `--projectId=<id>` overrides the project for every target.

Host runs also need `MONGO_URI`, `REDIS_HOST` and `REDIS_PORT`, which `env:pull` does not write. The
backend README shows how to set them for the Compose containers (`.env.local`), and
`bun run --cwd services/ai-passport-backend scripts/check-env.ts` confirms the generated file passes
the backend's startup validation once they are set.

Non-dev pulls (for example `--env=prod --only=ai-passport`) write `.env.<env>` overlays next to each
target's `.env`. `.gitignore` covers `.env.*` in every `env:pull` target directory (only `.env.example`
stays tracked), and `env:pull` refuses to write a secret file that git would not ignore. If you add a
target, add its directory to the ignore block in `.gitignore`.

### Backup and Compare Workflow

Use the backup command when you want a quick snapshot of the current generated
environment files before pulling from Infisical again.

```bash
# Copy each current .env to a matching .env.backup file
bun run env:backup

# Show which keys differ between .env and .env.backup
bun run env:compare-backup
```

The compare-backup command reports keys that were added, removed, or changed
between the current `.env` and `.env.backup` for each service.

The compare-infisical command reports keys that are missing from Infisical,
only present in Infisical, or have changed values compared to the current
local `.env` file. It does not print full secret values. Both compare commands
include the AI Passport backend; the Infisical comparison uses that target's
project ID and applies the same `.env.example` allowlist, composed
`CAREER_ONE_STOP_CONFIG`, and excluded container-only keys as `env:pull`.

## Service Targets

| Key       | Service            | Infisical Path(s)          | Dev file                                               | Staging file                                                   |
| --------- | ------------------ | -------------------------- | ------------------------------------------------------ | -------------------------------------------------------------- |
| `brain`   | Brain Service      | `/LearnCard/brain-service` | `services/learn-card-network/brain-service/.env`       | `services/learn-card-network/brain-service/.env.staging`       |
| `cloud`   | LearnCloud Service | `/LearnCard/cloud-service` | `services/learn-card-network/learn-cloud-service/.env` | `services/learn-card-network/learn-cloud-service/.env.staging` |
| `app`     | LearnCard App      | `/learn-card-app`          | `apps/learn-card-app/.env`                             | `apps/learn-card-app/.env.staging`                             |
| `lca-api` | LCA API            | `/LearnCard/lca-api`       | `services/learn-card-network/lca-api/.env`             | `services/learn-card-network/lca-api/.env.staging`             |

Each target pulls secrets from its specific Infisical folder path. To enable root-level (`/`) variable merging, add pipe-separated paths (e.g., `/|/LearnCard/brain-service`) to the INFISICAL_PATHS array in `scripts/pull-env.sh`.

## How It Works

1. The script (`scripts/pull-env.sh`) iterates over the service targets
2. For each target, it calls `infisical export --path=<path> --env=<env>` for each Infisical folder
3. Secrets from all paths are merged (later paths win on duplicate keys)
4. The result is written to the local `.env` file for `--env=dev` and to a
   matching overlay file such as `.env.staging` for non-dev environments

Generated `.env` files are gitignored and should **never** be committed.

### Validation and access

Each deployable owns a Zod contract in its config directory. Services validate
`process.env` once before initializing databases or clients and expose a typed
`environment` object. Browser applications validate Vite build inputs in
`vite.config` and resolve all runtime behavior through `TenantConfig`.

Direct `process.env` and `import.meta.env` reads outside those config modules are
rejected by ESLint. The environment contract verifier checks required inputs against
the matching `.env.example` and checked-in stage files; optional backend tuning can
use schema defaults. It rejects unknown example keys and checks actual source access.
Validation errors name the project, source, invalid
key, and example file without printing secret values.

Booleans accept only `true`, `false`, `1`, or `0`. Invalid explicit config stops
startup; unavailable remote tenant config may use only a previously validated
baked or cached value.

## Adding a New Service

Edit `scripts/pull-env.sh` and add entries to the three parallel arrays:

```bash
SERVICE_KEYS=(
  ...
  my-service        # short key for --only flag
)

INFISICAL_PATHS=(
  ...
  "/|/my-folder"    # "|"-separated Infisical paths to merge
)

LOCAL_ENV_FILES=(
  ...
  "path/to/my-service/.env"   # relative to repo root
)

SERVICE_LABELS=(
  ...
  "My Service"      # human-readable name
)
```

## Notes on the Current Infisical Structure

The "LearnCard" Infisical project has this folder layout:

```
/                           ← shared root vars (NEO4J_*, METABASE_*, POSTMARK_*, etc.)
├── LearnCard/
│   ├── brain-service/      ← SEED, SKILL_EMBEDDING_*, SMART_RESUME_*
│   ├── cloud-service/      ← JWT_SIGNING_KEY, LEARN_CLOUD_*, RSA_PRIVATE_KEY, XAPI_*
│   ├── lca-api/            ← GOOGLE_APPLICATION_CREDENTIAL, OPENAI_API_KEY, SEED
├── learn-card-app/         ← build controls only; runtime values live in TenantConfig
│   └── fastlane/           ← CI/CD keys, not pulled by default
```

### Known Gaps

- **ScoutPass app** (`apps/scouts/`) uses a separate Infisical project ("ScoutPass") — not yet wired into this script.
- **Example apps** (`examples/app-store-apps/`) are developer-specific and not pulled from Infisical.
- `.env.example` files are contract-checked; update the schema and example together.

## Infisical → AWS secrets sync

Deployed Lambda stages read secrets from an AWS Secrets Manager runtime bundle
instead of Lambda environment variables. Infisical's native **AWS Secrets
Manager** integration keeps those bundles in sync with the source of truth in
Infisical.

### One-time AWS access setup

Infisical authenticates to AWS with an **Assume Role** connection:

1. Have an administrator apply [infra/aws/infisical-sync](infra/aws/infisical-sync/README.md)
   in account `206533012615`, region `us-east-1`, supplying `infisical_project_id`.
2. The role trusts the Infisical US principal `arn:aws:iam::381492033652:root`
   with **External ID equal to the Infisical project ID**.
3. In Infisical, create an AWS connection using **Assume Role**, the Terraform
   role ARN output, and that same project ID as the External ID.

The Terraform policy grants only the required list/batch-read actions and scoped
read/create/update/tag actions for the three runtime-secret namespaces. It grants
no `DeleteSecret`; do not replace it with `secretsmanager:*`.

### Create the six sync integrations

Runtime bundles live in a dedicated Infisical project, **LearnCard Runtime**,
separate from the hand-organized LearnCard and ScoutPass projects that
`pull-env.sh` reads. Its project ID (shown in the project's settings; supply it as
`TF_VAR_infisical_project_id`, never commit it) is the `sts:ExternalId` the sync
roles trust.

There is one sync role, and one project-level AWS connection, per **service
stage**, each limited by IAM to that stage's bundles in both regions:

| AWS connection                      | Role                                      | May write                              |
| ----------------------------------- | ----------------------------------------- | -------------------------------------- |
| `learncard-aws-runtime-secrets-dev` | `learncard-infisical-sync-production-dev` | `<service>/dev/runtime-secrets`        |
| `learncard-aws-runtime-secrets`     | `learncard-infisical-sync-production`     | `<service>/production/runtime-secrets` |

Syncs from the `staging` environment use the dev connection; syncs from `prod`
use the production connection. A staging sync therefore cannot read (import) or
overwrite a production bundle, whatever folder or initial behavior it is given.

Within a stage, tenants are separated by region, not IAM: either connection can
reach both LearnCard (us-east-1) and ScoutPass (eu-west-1) bundles for its stage.
Creating or editing syncs and connections is therefore limited to the project's
admins; keep project membership to the people who run deploys, and grant others
read-only roles scoped to folders if they need access.

Create one Many-To-One auto-sync integration per `(tenant, service, stage)`,
each mapping an Infisical source folder to a single AWS secret: six for
LearnCard (us-east-1) and six for ScoutPass (eu-west-1). Use these settings on
every integration:

- **Sync behavior**: Many-To-One (all keys in the source folder → one JSON
  SecretString).
- **Auto-sync**: enabled (pushes on every Infisical change).
- **Disable Secret Deletion**: enabled (the role cannot delete AWS secrets).

Infisical environment → stage mapping:

| Infisical environment | Stage        |
| --------------------- | ------------ |
| `staging`             | `dev`        |
| `prod`                | `production` |

Folder → AWS secret mapping:

| Infisical source folder (LearnCard Runtime) | AWS Secrets Manager secret                    | Region      |
| ------------------------------------------- | --------------------------------------------- | ----------- |
| `/learncard/lca-api/runtime`                | `lca-api/<stage>/runtime-secrets`             | `us-east-1` |
| `/learncard/brain-service/runtime`          | `brain-service/<stage>/runtime-secrets`       | `us-east-1` |
| `/learncard/cloud-service/runtime`          | `learn-cloud-service/<stage>/runtime-secrets` | `us-east-1` |
| `/scouts/lca-api/runtime`                   | `lca-api/<stage>/runtime-secrets`             | `eu-west-1` |
| `/scouts/brain-service/runtime`             | `brain-service/<stage>/runtime-secrets`       | `eu-west-1` |
| `/scouts/cloud-service/runtime`             | `learn-cloud-service/<stage>/runtime-secrets` | `eu-west-1` |

Each sync is many-to-one with auto-sync on: every change in the folder rewrites the whole AWS
secret from the folder's contents. **Never add or edit keys directly on the AWS secret**; put them
in the Infisical folder. A key that exists only in AWS is dropped on the next sync (2026-11-04:
`ESCROW_ENCLAVE_REMOTE_URL`/`ESCROW_ENCLAVE_REMOTE_TOKEN`, written straight into
`lca-api/production/runtime-secrets` at the escrow cutover, vanished when another key was added in
Infisical, and production escrow was unavailable until they were added to the folder).

ScoutPass reuses the same secret names because its services deploy to the same
stage names in a different region; the region (plus admin-only sync creation)
keeps the two tenants apart.

These folders already exist in `staging` and `prod`; the project's `dev`
environment is unused. They are dedicated sync sources, separate from the CLI
export folders (`/LearnCard/lca-api`, `/LearnCard/brain-service`,
`/LearnCard/cloud-service`) in the LearnCard project, which `scripts/pull-env.sh`
keeps reading unchanged. The Infisical service name is `cloud-service`, while the
AWS name is `learn-cloud-service`.

When a bundle already exists in AWS (for example `lca-api/dev/runtime-secrets`),
create its sync with initial behavior **Import, prioritize destination** so the
existing keys are copied into the folder instead of overwritten. Use **Overwrite
destination** only for bundles that do not exist yet, after populating the folder.

### Per-environment cutover

Cut each service over one stage at a time (`dev`, then `production`), one
`(service, stage)` bundle at a time. A stage without a `RUNTIME_SECRETS_ID` keeps
using its GitHub secret fallbacks, so services and stages can migrate independently:

1. Provision the AWS runtime bundle and wire its Infisical sync integration.
2. Confirm the synced SecretString includes every required private runtime key
   for that service as a string. For lca-api it must exclude `OIDC_CLIENT_SECRET`.
   A partial bundle is not sufficient once all secret environment fallbacks are
   omitted in bundle mode.
3. Set the deploy environment's `RUNTIME_SECRETS_ID` GitHub variable to the
   bundle's name or ARN, then redeploy so the functions load it.
4. Verify the stage boots and reads values from the bundle.
5. Recycle functions after rotation; warm processes cache the bundle. To roll
   back, unset `RUNTIME_SECRETS_ID` and redeploy with the retained GitHub secrets.
   Retiring legacy GitHub secrets is a later operator action, not part of this change.

| Service    | GitHub environment (`dev` / `production`)                                | Bundle ID (`dev` / `production`)                                                             |
| ---------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| lca-api    | `lca-api-staging` / `lca-api-production`                                 | `lca-api/dev/runtime-secrets` / `lca-api/production/runtime-secrets`                         |
| Brain      | `learn-cloud-network-api-staging` / `learn-cloud-network-api-production` | `brain-service/dev/runtime-secrets` / `brain-service/production/runtime-secrets`             |
| LearnCloud | `learn-cloud-storage-api-staging` / `learn-cloud-storage-api-production` | `learn-cloud-service/dev/runtime-secrets` / `learn-cloud-service/production/runtime-secrets` |

lca-api's bundle holds `GOOGLE_APPLICATION_CREDENTIAL`, `OPENAI_API_KEY`, `SEED`, and escrow secrets when used. It also holds the ClassLink and transcript-issuer settings `CLASSLINK_CLIENT_SECRET`, `CLASSLINK_IDENTITY_KEY`, `CLASSLINK_PII_KEY`, `CLASSLINK_PII_KEY_PREVIOUS`, `CLASSLINK_CLIENT_ID`, `CLASSLINK_TENANTS`, and `TRANSCRIPT_ISSUERS`: the client ID is not secret, but the tenant map and issuer endpoints name specific districts and partners, so they stay out of the public stage files. See "ClassLink district identity configuration" below for the two ClassLink keys: `CLASSLINK_IDENTITY_KEY` must never change, while `CLASSLINK_PII_KEY` can be rotated with `CLASSLINK_PII_KEY_PREVIOUS`. Do not put these keys in `config/config.<stage>.json`: stage files are public and would publish district and partner details. (At runtime the precedence is real env > runtime secrets bundle > stage file > base, so a stage-file value would not override the bundle anyway.) Only the generic keys `CLASSLINK_DISCOVERY_URL`, `CLASSLINK_REDIRECT_URIS` and `CLASSLINK_MAX_AUTH_AGE_SECONDS` belong in `config/config.<stage>.json`.

`TRANSCRIPT_ISSUERS` is the only transcript issuer source: a JSON object mapping an issuer key to `{ endpoint, audience, did, profileId?, recordType? }`, for example `{"example-records":{"endpoint":"https://records.example.org/transcript-requests","audience":"example-records","did":"did:web:records.example.org","profileId":"example-records"}}`. `did` is the DID the partner signs transcripts with (`vc.issuer`). `profileId` is the partner's LearnCard Network sender profile. Both are required to offer transcripts so the app can recognize delivery. The network rewrites every profile's DID to `did:web:<network>:users:<profileId>`, so the sender is matched by profile ID, never by DID. A `CLASSLINK_TENANTS` tenant selects an issuer with `transcriptIssuer`; tenants that omit it use the `"default"` registry entry. `recordType` is optional, `"official"` or `"unofficial"`: what the issuer sends, so the app can label it ("Get your unofficial transcript"). Leave it unset when unknown; the app then uses neutral wording. `transcripts.getStatus` exposes `issuerDid`, `issuerProfileId` and `recordType`. Unknown issuer keys disable transcripts for that tenant without disabling sign-in. Endpoints must use HTTPS; HTTP is allowed only to `localhost`, `127.0.0.1` or `::1` outside production. Each issuer requires a `did:` URI.

Before deploying, run `bun run config:check` from `services/learn-card-network/lca-api` with the intended environment exported. This offline check shares the runtime tenant/issuer parsers and key decoder; it does not load AWS secrets or contact providers. It prints sanitized problems and exits 1 for malformed registries, unknown issuer references (including an enabled tenant's implicit `default`), missing delivery identity, unsafe endpoints, missing client credentials/redirect list, or invalid keys. PII keys and any supplied identity/previous key must be canonical base64 encoding exactly 32 bytes. An unset identity key retains the runtime PII-key fallback only before rotation; configure the permanent identity key before rotating PII keys.

ClassLink personal email (account continuity, LC-2409) has two non-secret lca-api settings. `CLASSLINK_ACCOUNT_CONTINUITY_ENABLED` (boolean, default `false`) is the master switch: while false, `classlink.startPersonalEmail`/`verifyPersonalEmail` refuse everyone with reason `disabled`. It is `true` in `config/config.dev.json` (staging); set it in your local `.env` to test locally; production stays off until rollout. `CLASSLINK_ACCOUNT_CONTINUITY_DEFAULT` (optional JSON, for example `{"personalEmail":"all","minimumAge":13}`) is layered over the code default `{"personalEmail":"nonStudents","approval":"none"}`; it names no district, so it may live in the stage file. Keys: `personalEmail` (`off`, `nonStudents`, `all`), `minimumAge` (integer 13-21, students only), `approval` (`none`, or `guardian`, which refuses every student until guardian approval exists). Unknown keys are invalid. An invalid value is logged once and replaced by `{personalEmail:"off"}` over the code default; a district whose own `accountContinuity` sets `personalEmail` still uses its own value. ClassLink sign-in is unaffected. Per-district overrides go in the district's `CLASSLINK_TENANTS` entry as `accountContinuity` (any subset of the same keys), in the runtime bundle because they name districts; an invalid district value turns personal email off for that district only. Changes need a recycle like the other ClassLink settings. `bun run config:check` validates both strictly and warns (without failing) on `all` without `minimumAge` and on `guardian`.

A district's `CLASSLINK_TENANTS` entry may also set `schoolEmailAliasMaxIdleDays` (a whole number of days, 0-3650; default 365). Once a student's personal email becomes their sign-in email, the school email keeps signing in by email code only while the student has signed in with ClassLink within this many days (and the domain is still in `allowedEmailDomains`). `0` turns the school-email alias off for that district. An invalid value makes `CLASSLINK_TENANTS` invalid, like any other tenant field; `bun run config:check` names the entry.

When `CLASSLINK_TENANTS` is unset or blank, the check prints `ClassLink not configured` and exits 0 without checking other settings. This is the check's opt-out: runtime sign-in can still operate without tenant overrides. Use `{}` to check sign-in configuration without overrides. The existing lca-api integration CI job runs a public transcript-enabled fixture; it does not validate deployment secrets. Runtime warning/degradation behavior is unchanged, so run the check against the actual deployment environment separately.

lca-api signs transcript requests as `did:web:<DOMAIN_NAME>` (the same identity `/.well-known/did.json` publishes when `DOMAIN_NAME` is set), never as the hostname a request arrived on. `DOMAIN_NAME` is already set in each stage's `config/config.<stage>.json`. Offline runs and tests without it sign as `did:web:localhost%3A<PORT>`; any other deployment without `DOMAIN_NAME` refuses transcript requests (`PRECONDITION_FAILED`, logged as `transcripts.request.requester_did_unconfigured`) rather than sign as localhost.

Brain's bundle holds `SEED`, `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD`,
`POSTMARK_API_KEY`, `MESSAGEBIRD_AUTH_TOKEN`, `SENTRY_DSN`, `POSTHOG_API_KEY`,
`SKILL_EMBEDDING_GOOGLE_API_KEY`, `SMART_RESUME_CLIENT_ID`, `SMART_RESUME_ACCESS_KEY`,
`SMART_RESUME_CONTRACT_URI`, `CREDENTIAL_REFRESH_DIGEST_SECRET`,
`SHARE_LINK_REQUEST_HASH_SECRET`, `APP_STORE_ADMIN_PROFILE_IDS`, `LOGIN_PROVIDER_DID`,
and `NOTIFICATIONS_SERVICE_WEBHOOK_URL` when those integrations are used. Campaign email
also uses `CAMPAIGN_UNSUBSCRIBE_SECRET` and optionally `POSTMARK_BROADCAST_STREAM`
(default `broadcast`); manage them in the Infisical runtime folder described above.
Optional provider credentials `SKILLS_PROVIDER_API_KEY`, `TWILIO_ACCOUNT_SID`, and
`TWILIO_AUTH_TOKEN` also belong in the bundle, never stage files.
Both checked-in Brain stages enable credential refresh, so include its digest secret;
active share links also require the stable request-hash secret (at least 32 bytes).
Nova skill embeddings (LC-2206) need no credential: Brain calls Amazon Nova 2 Multimodal
Embeddings on Bedrock with its Lambda execution role (SigV4). Keep
`SKILL_EMBEDDING_GOOGLE_API_KEY` in the bundle while semantic search reads the legacy Google
index (`SKILL_EMBEDDING_BEDROCK_READ_ENABLED` is `false` in every checked-in stage) and through
the rollback window after the flag is flipped; the LC-2206 cleanup removes it.

LearnCloud's bundle holds `LEARN_CLOUD_SEED`, `LEARN_CLOUD_MONGO_URI`,
`LEARN_CLOUD_MONGO_DB_NAME`, `RSA_PRIVATE_KEY`, `RSA_PUBLIC_KEY`, `JWT_SIGNING_KEY`,
`XAPI_ENDPOINT`, `XAPI_USERNAME`, `XAPI_PASSWORD`, and `SENTRY_DSN` when used.
Preserve PEM newlines as JSON string escapes. Even `XAPI_ENDPOINT` is bundle-only
in bundle mode; it is not an infrastructure passthrough.

Deployment preflight checks validate Brain's GitHub credential fallbacks only when
the bundle ID is unset. They cannot inspect a bundle without AWS access, so verify
bundle completeness before enabling the ID and smoke-test both API and scheduled
handlers after deploying. No GitHub variables or secrets need to be deleted for cutover.

Until a stage's `RUNTIME_SECRETS_ID` is configured, the existing GitHub secret
**fallback is retained** — keep those secrets until every stage has opted in.
Checked-in, non-secret per-stage config now lives in each service's
`config/config.<stage>.json` and is no longer passed through the deploy workflow;
`SENTRY_ENV` moved there too, while the build-time `SENTRY_AUTH_TOKEN` / `SENTRY_ORG`
/ `SENTRY_PROJECT` sourcemap-upload inputs stay in the deploy step.

**`OIDC_CLIENT_SECRET` is the lca-api exception.** It is the confidential broker
client secret for the lca-api OIDC Lambda only. Keep it as a GitHub-environment
secret on the OIDC function and **never** place it in the runtime bundle. The OIDC
function makes no AWS Secrets Manager calls for it.

For lca-api, `trpc`, `api`, and `seedMigration` use `SigningAuthorityExecutionRole`
and receive the bundle ID. `didWeb` and `swagger` also receive it, but use the
Serverless default execution role with only a scoped runtime-bundle read grant, not
the signing-authority KMS grant. Functions with explicit roles do not inherit that
default role's permissions. OIDC uses a separate entrypoint and focused
configuration so it needs no API seed or Mongo credentials in bundle mode; its
independent signing-key secret remains on `OidcExecutionRole`.

Brain-service and learn-cloud-service each run every function on a single generated
execution role whose only Secrets Manager grant is a scoped read of that service's
`<service>/<stage>/runtime-secrets-*`. serverless-lift owns Brain's SQS queues and
their IAM; the runtime-bundle grant sits alongside those queue policies, not in
place of them.

## Self-hosting

Self-hosters do not use Infisical or AWS secrets at all. Copy
`config/config.example.json` to `config/config.<stage>.json` (or just provide a
plain `.env`) and fill in the public values for your deployment. For a new stage
name, register a static JSON import in `src/config/stageConfig.ts` and rebuild.
Set `CONFIG_STAGE` to select that stage; keep credentials in `.env`. Real
environment variables always win.

## Troubleshooting

**"infisical CLI not found"** — Install it per the instructions above.

**"failed to export path"** — You may not have access to that Infisical folder, or the path doesn't exist for the selected environment. Check `infisical secrets --path=<path> --env=<env>` to debug.

**Missing variables** — Compare the generated `.env` against the `.env.example` in the same directory. Any vars not in Infisical need to be added there or filled in manually.

**Authentication expired** — Run `infisical login` again.

## Local multi-credential sharing (LC-2187)

`apps/learn-card-app/compose-local.yaml` supplies a matching local Brain/LearnCloud
trust configuration, including LearnCloud's Redis replay store. Rebuild/recreate
that local stack and enable the client-side LaunchDarkly flag
`share-multiple-enabled` to exercise the sharing flow. No additional untracked
service `.env` entries are needed for this Compose setup. These Compose values
explicitly override the corresponding entries in service `env_file` files.

For services running directly on the host, add these settings to the existing
service `.env` files (keep the normal database, seed, and Redis configuration):

**Brain** (local port 4000, `IS_OFFLINE=true`):

```dotenv
SHARE_LINK_MAINTENANCE_NAMESPACE=learncard-local
SHARE_LINK_MAINTENANCE_ORIGIN=http://localhost:4100
SHARE_LINK_MAINTENANCE_AUDIENCE=did:web:localhost%3A4100
SHARE_LINK_MAINTENANCE_ALLOW_INSECURE_LOOPBACK=true
SHARE_LINK_OWNER_API_NAMESPACE=learncard-local
```

LC-2189 also requires host-run Brain to set `SHARE_LINK_REQUEST_HASH_SECRET` to a
stable value of at least 32 bytes (generate one with `openssl rand -hex 32`).
The tracked local Compose stack supplies a clearly labeled development-only
fallback instead; never use that fallback in a deployed environment.

**LearnCloud** (local port 4100):

```dotenv
SHARE_CONTENT_AUDIENCE=did:web:localhost%3A4100
SHARE_CONTENT_SERVICE_DIDS=did:web:localhost%3A4000
SHARE_CONTENT_VERIFICATION_METHODS=did:web:localhost%3A4000#owner
SHARE_CONTENT_NAMESPACE_BINDINGS='{"did:web:localhost%3A4000":["learncard-local"]}'
```

LearnCloud also requires `REDIS_HOST` and `REDIS_PORT` pointing to its running
Redis replay store. Brain publishes its service signing method as `#owner` in
`http://localhost:4000/.well-known/did.json`. If you change the ports or identities,
update both sides together. Restart both services after changing their environment.
A coworker whose existing `.env` files already provide matching values can simply
rebuild/restart and test. Missing trust configuration leaves the share-content
routes disabled; enabling the UI flag alone does not enable the backend.

These are public, local-development identities, not production credentials.
Deployed environments must explicitly provision their own HTTPS LearnCloud origin,
audience, allowed Brain identity, exact signing method, namespace binding, and
Redis replay store. Do not enable the insecure-loopback option there.

### Deployment configuration

Brain's `SHARE_LINK_MAINTENANCE_*` and LearnCloud's `SHARE_CONTENT_*` trust values
are **non-secret per-stage config** and are now checked in under each service's
`config/config.<stage>.json`, not passed through `.github/workflows/deploy.yml`.
The deploy step no longer forwards them (nor `DOMAIN_NAME`, `SENTRY_ENV`,
`SERVER_URL`, `POSTMARK_FROM_EMAIL`, `MESSAGEBIRD_ORIGINATOR`,
`CLIENT_APP_DOMAIN_NAME`, `OIDC_TRUSTED_ISSUERS`, `OIDC_EXPECTED_AUDIENCE`,
`CREDENTIAL_REFRESH_ENABLED` / `_NOTIFICATION_WINDOW_HOURS`,
`SKILL_EMBEDDING_BEDROCK_*` / `SKILL_EMBEDDING_DIMENSION` / `SKILL_EMBEDDING_GOOGLE_MODEL`, and the other captured stage keys). Existing
`SEED` / `LEARN_CLOUD_SEED` and the other credential secrets remain unchanged as
fallbacks used only when `RUNTIME_SECRETS_ID` is unset.

LC-2189 still requires a private, stable 32+ byte GitHub Actions secret named
`SHARE_LINK_REQUEST_HASH_SECRET` for Brain. Generate it once with
`openssl rand -hex 32`; the Brain deployment workflow forwards it to Lambda as a
credential fallback. Do not use the local Compose fallback in a deployed environment.

The matching GitHub environments remain:

| Stage                | Brain environment                    | LearnCloud environment               |
| -------------------- | ------------------------------------ | ------------------------------------ |
| LearnCard staging    | `learn-cloud-network-api-staging`    | `learn-cloud-storage-api-staging`    |
| LearnCard production | `learn-cloud-network-api-production` | `learn-cloud-storage-api-production` |
| ScoutPass staging    | `scout-network-api-staging`          | `scout-storage-api-staging`          |
| ScoutPass production | `scout-network-api-production`       | `scout-storage-api-production`       |

To change a stage's trust values, edit that service's `config/config.<stage>.json`
(Brain: `SHARE_LINK_MAINTENANCE_NAMESPACE` / `_ORIGIN` / `_AUDIENCE`; LearnCloud:
`SHARE_CONTENT_AUDIENCE` / `_SERVICE_DIDS` / `_VERIFICATION_METHODS` /
`_NAMESPACE_BINDINGS`) and redeploy. Keep Brain's audience and LearnCloud's
`SHARE_CONTENT_AUDIENCE` identical, set `SHARE_CONTENT_SERVICE_DIDS` to the deployed
Brain `did:web:<brain-host>`, `SHARE_CONTENT_VERIFICATION_METHODS` to Brain's exact
signing method (normally `did:web:<brain-host>#owner`), and
`SHARE_CONTENT_NAMESPACE_BINDINGS` to raw JSON mapping that Brain DID to its
namespace. These files are committed and world-readable, so they must contain only
deployed public identities — never local/loopback identities or secrets. Keep the
namespace stable after creating links. The deploy workflow forces insecure loopback
off. The owner API inherits the maintenance namespace, so no separate owner
namespace value is required.

Redeploy both services after editing the stage config (rebuilding the frontend alone
will not update Lambda configuration), then enable `share-multiple-enabled` in
LaunchDarkly. Check create/open/revoke in the target environment, including opening
a copied link in a signed-out browser. Missing values keep sharing disabled.

# ClassLink district identity configuration

`CLASSLINK_TENANTS` accepts optional `stateStudentIdSource`: `{ "type": "sourcedId" }`
or `{ "type": "apiField", "field": "student_id" }`. This overrides legacy
`stateStudentIdField`, which defaults to empty. Values come only from verified token
claims, never userinfo. In some states the roster sourcedId is the state student ID.
Optional `stateStudentIdPattern` is a compilable regex of at most 200 characters,
fully matched after trimming (`^(?:pattern)$`); `"[0-9]{10}"` is an example only.
Mismatch means missing, with the existing test-stage-only fallback still available.

ClassLink uses two keys, each base64 of exactly 32 random bytes (for example
`openssl rand -base64 32`), both in the runtime secrets bundle:

- `CLASSLINK_IDENTITY_KEY` derives the opaque identity keys
  (`classlink:<tenant>:v1:<HMAC>`) and new Firebase UIDs. **Never rotate it**: a
  different key gives every student a new identity key and Firebase UID, so they
  would land in a new, empty account. If it is unset, lca-api falls back to
  `CLASSLINK_PII_KEY` and logs `classlink.identity_key.fallback` once per process, so
  identities created before the split keep resolving. Before you ever rotate
  `CLASSLINK_PII_KEY`, set `CLASSLINK_IDENTITY_KEY` to the current
  `CLASSLINK_PII_KEY` value. The fallback is refused while
  `CLASSLINK_PII_KEY_PREVIOUS` is set (a rotation is in progress): sign-in fails
  closed with `PRECONDITION_FAILED` and logs
  `classlink.identity_key.fallback_during_rotation` until `CLASSLINK_IDENTITY_KEY`
  is set to the pre-rotation key. Without either key, or with an invalid
  `CLASSLINK_IDENTITY_KEY` (no fallback then), sign-in fails closed with
  `PRECONDITION_FAILED`.
- `CLASSLINK_PII_KEY` encrypts stored state student IDs (AES-256-GCM, payload
  `v2:<key id>:<data>`; older `v1:` payloads are still read). It can be rotated:
  move the old value to `CLASSLINK_PII_KEY_PREVIOUS`, set a new
  `CLASSLINK_PII_KEY`, and remove the previous key after
  `CLASSLINK_MAX_AUTH_AGE_SECONDS` (IDs expire by then anyway). Without
  `CLASSLINK_PII_KEY`, sign-in still works but state student IDs are not stored, so
  transcript requests report `no_state_id` and `classlink.pii.key_missing` is
  logged.

The roster sourcedId is never sent to transcript issuers or stored in readable form;
otherwise it is used only as input to the HMAC identity key. The one exception is a
district that sets `stateStudentIdSource` to `{ "type": "sourcedId" }`: there the
sourcedId is the state student ID, so it is stored encrypted with
`CLASSLINK_PII_KEY` under the same short retention and sent only as
`state_student_id` in the signed transcript request.
