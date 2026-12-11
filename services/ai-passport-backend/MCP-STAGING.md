# Staging MCP server (mcp-learncard-staging)

The same staging Fly app can also host Recognition on a dedicated hostname. See the [Recognition staging runbook](../learn-card-network/recognition-mcp/STAGING.md) for enrollment and OAuth setup.

A second Fly app that runs the same image as production `mcp-learncard`, pointed at staging
backends. Config: `fly.mcp.staging.toml`. Pushes to `main` deploy it from CI once the setup in
[CI deploy](#ci-deploy) is done. The runbook below does the same by hand.

Production is untouched: different app, different toml, different issuer.

## What it points at

| Setting                     | Staging value                                                                                 | Source                                                           |
| --------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Fly app                     | `mcp-learncard-staging`                                                                       | this PR                                                          |
| Resource (`MCP_SERVER_URL`) | `https://mcp-learncard-staging.fly.dev/`                                                      | this PR (Fly hostname; no DNS change)                            |
| Issuer (`DOMAIN`)           | `https://staging-lca-backend.fly.dev/` (staging AI Passport API)                              | `apps/learn-card-app/environments/learncard/config.staging.json` |
| LearnCard Network (brain)   | `https://staging.network.learncard.com/trpc`                                                  | `ENVIRONMENTS.md`, `config.staging.json`                         |
| LearnCloud                  | `https://staging.cloud.learncard.com/trpc`                                                    | `ENVIRONMENTS.md`, `config.staging.json`                         |
| App URL (`LCA_URL`)         | `https://staging.learncard.ai`                                                                | `config.staging.json` (`domain`)                                 |
| Service DID                 | `did:web:staging.network.learncard.com:users:learn-cloud`                                     | `ENVIRONMENTS.md`                                                |
| Consent contract            | `lc:network:staging.network.learncard.com/trpc:contract:9eade6a7-7181-4509-b805-d26e30a8f7f1` | `ENVIRONMENTS.md`                                                |

The MCP server verifies bearer tokens with `JWT_SECRET`, and the staging API issues them. So the
staging MCP app must share the staging API app's `JWT_SECRET`, `SEED`, `AI_PRIVACY_KEY`,
`MONGO_URI`, Redis and Qdrant. Never use production values. Copy values out of band (Infisical or
the staging API's own secret store) and never paste them into tickets, chat, or CI logs.

## Variables

Non-secret, in `fly.mcp.staging.toml` `[env]`: `AWS_REGION`, `DOMAIN`, `MCP_SERVER_URL`, `LCA_URL`,
`LEARNCARD_NETWORK_URL`, `LEARNCARD_CLOUD_URL`, `LEARNCARD_DID_WEB`, `LEARNCARD_CONTRACT_URI`.
`LCA_URL` is the app the `save_session_summary` link points at. It defaults to `https://learncard.app`.

Non-secret, passed with `--env` at deploy time because they differ per environment and are not
in git. Copy them from the staging API app (`fly config show -a staging-lca-backend`), or check
that they are unset there too:

- `AWS_ROLE_ARN`: staging privacy-runtime role. Never the production role from `fly.toml`.
- `BEDROCK_GUARDRAIL_ID`, `BEDROCK_GUARDRAIL_VERSION`: staging Guardrail. Version must be numeric, not `DRAFT`.
- `QDRANT_HOST`, `QDRANT_PORT`, `QDRANT_HTTPS`: the staging API's Qdrant endpoint.
- `REDIS_PREFIX`, `QDRANT_PREFIX`: must equal the staging API's prefixes. The code default is `default`.
- `MONGO_DB`: must equal the staging API's. The code default is `consent_flow_chat`, and the service
  passes it to `client.db(MONGO_DB)` even when `MONGO_URI` names a database.
- Embedding generation, which must match the staging API or the MCP reads and writes different
  vectors (`src/ai/embedding-generation.ts`). With none of these set, the app uses Nova only:
  `LLM_PROVIDER`, `EMBEDDINGS_PROVIDER`, `EMBEDDINGS_READ_GENERATION`,
  `EMBEDDINGS_WRITE_GENERATION`, `EMBEDDINGS_DUAL_WRITE`, `BEDROCK_EMBEDDINGS_ENABLED`.
  Valid generations are `openai1536` and `nova1024v1`.

Fly secrets (names only). Required to boot:

- `MONGO_URI`
- `SEED`
- `JWT_SECRET`
- `AI_PRIVACY_KEY`
- `REDIS_HOST`
- `REDIS_PORT`
- `AWS_WEB_IDENTITY_TOKEN_FILE` (the path to the Fly web-identity token file, not a token)

Secrets that apply only if the staging API uses them: `REDIS_PASSWORD`, `QDRANT_API_KEY`,
`SENTRY_DSN`. `OPENAI_API_KEY` is required whenever the staging API reads or writes the
`openai1536` generation (`EMBEDDINGS_PROVIDER=openai`, an `openai1536` read or write generation, or
`EMBEDDINGS_DUAL_WRITE=true`) or runs `LLM_PROVIDER=openai`. A Bedrock LLM does not remove that need.

Do not set `DOMAIN`, `MCP_SERVER_URL`, `LCA_URL`, `QDRANT_HOST`, `QDRANT_PORT`, `QDRANT_HTTPS`,
`QDRANT_PREFIX`, `REDIS_PREFIX`, or `AWS_BEARER_TOKEN_BEDROCK` as Fly secrets.
A secret wins over `[env]` and `--env`, and the app would run a different value than the one you read.
`QDRANT_API_KEY` is the one Qdrant setting that is a secret. `MONGO_DB` is either a secret or an `--env`
value, never both. The live app has it as a secret today, and the CI job accepts either (see
[CI deploy](#ci-deploy)).

## Prerequisites

Do these before the runbook. Both are manual steps outside this PR.

### A. Redeploy the staging API with the discovery fix

The staging API (`staging-lca-backend`) currently advertises `//oauth/register`,
`//oauth/authorize` and `//oauth/token`, because it joins its `DOMAIN` (which ends in `/`) to
`/oauth/...` with string concatenation. A POST to the double-slash register URL returns 401, so
the Inspector can't register. This PR joins them with one slash. Deploy the staging API from a
commit that includes it (this branch, or `main` after merge) using the existing
`deploy-ai-passport-backend` staging leg.

Check the result before moving on:

```fish
curl -sS https://staging-lca-backend.fly.dev/.well-known/oauth-authorization-server \
  | jq -r '.issuer, .authorization_endpoint, .token_endpoint, .registration_endpoint'
# Expect exactly one slash after the host in the last three lines:
#   https://staging-lca-backend.fly.dev/
#   https://staging-lca-backend.fly.dev/oauth/authorize
#   https://staging-lca-backend.fly.dev/oauth/token
#   https://staging-lca-backend.fly.dev/oauth/register
```

The issuer line keeps its trailing slash on purpose. The MCP compares it to its own `DOMAIN`.

### B. Let the new app assume the staging AWS role

Fly signs a per-machine OIDC token whose `sub` is `<fly-org>:<app>:<machine>`
([Fly's OIDC post](https://fly.io/blog/oidc-cloud-roles/)). A trust policy that names only the
API app doesn't cover `mcp-learncard-staging`. The repo doesn't hold the role's trust policy or its
`sub` format (it lives in AWS, and `ENVIRONMENTS.md` only says it must allow the Fly app), so check
the role named by `STAGING_AWS_ROLE_ARN` in the AWS console or with `aws iam get-role`.

If the `sub` condition names the API app, add this app. The condition keys use your Fly org slug
and the issuer URL of the provider already registered in IAM:

```json
"Condition": {
  "StringEquals": { "oidc.fly.io/<fly-org>:aud": "sts.amazonaws.com" },
  "StringLike": {
    "oidc.fly.io/<fly-org>:sub": [
      "<fly-org>:staging-lca-backend:*",
      "<fly-org>:mcp-learncard-staging:*"
    ]
  }
}
```

The `Principal` stays `arn:aws:iam::<account>:oidc-provider/oidc.fly.io/<fly-org>`. A `<fly-org>:*:*`
wildcard also works but trusts every app in the org. Step 5 proves it end to end.

### C. Match the staging API's data settings

Compare these with `fly config show -a staging-lca-backend` and, for secrets, compare digests only
(`fly secrets list -a staging-lca-backend` against `-a mcp-learncard-staging`):

- `MONGO_URI` and `MONGO_DB` point at the same database.
- `REDIS_*`, `REDIS_PREFIX`, `QDRANT_*`, `QDRANT_PREFIX` match.
- The embedding settings listed above match, and `OPENAI_API_KEY` is set if they need it.
- `JWT_SECRET`, `SEED`, `AI_PRIVACY_KEY` match.

## Runbook

Run from the monorepo root. Needs `fly auth login` and an org that may create apps.

The commands are written for fish, with no `$(...)`, no `VAR=value command`, and no heredocs.
They use `set -x NAME value` to export a variable. In bash, use `export NAME=value` instead. Replace
the ALL_CAPS placeholders (`YOUR_ORG`, `YOUR_ROLE_ARN`, ...) with real values. Don't paste secret
values into the command line or this repo.

### 1. Create the app

```fish
fly apps create mcp-learncard-staging --org YOUR_ORG
```

### 2. Set the secrets

`--stage` writes secrets without restarting anything, and the commands print names, not values.

**Option 1: import from the shell.** If the staging API's secrets are already exported in your
shell (for example from `fly ssh console -a staging-lca-backend -C printenv` or your secret
manager), pipe only the names the MCP needs. A bare `printenv | fly secrets import` also sends
`PATH`, `HOME` and the non-secret settings below, and the non-secret ones must not become Fly
secrets (a secret overrides the toml and `--env`).

```fish
env | grep -E '^(MONGO_URI|SEED|JWT_SECRET|AI_PRIVACY_KEY|REDIS_HOST|REDIS_PORT|REDIS_PASSWORD|AWS_WEB_IDENTITY_TOKEN_FILE|QDRANT_API_KEY|SENTRY_DSN)=' | fly secrets import --stage -a mcp-learncard-staging
```

Drop `REDIS_PASSWORD`, `QDRANT_API_KEY` and `SENTRY_DSN` from the pattern if the staging API doesn't
have them. `fly secrets import --help` lists the flags for your flyctl version.

**Option 2: set by name.** Export each value first, then:

```fish
fly secrets set --stage -a mcp-learncard-staging MONGO_URI="$MONGO_URI" SEED="$SEED" JWT_SECRET="$JWT_SECRET" AI_PRIVACY_KEY="$AI_PRIVACY_KEY" REDIS_HOST="$REDIS_HOST" REDIS_PORT="$REDIS_PORT" AWS_WEB_IDENTITY_TOKEN_FILE="$AWS_WEB_IDENTITY_TOKEN_FILE"
```

Add `REDIS_PASSWORD="$REDIS_PASSWORD"`, `QDRANT_API_KEY="$QDRANT_API_KEY"` and `SENTRY_DSN="$SENTRY_DSN"`
to that command if the staging API has them.

**Only if staging uses OpenAI embeddings or an OpenAI LLM.** Startup fails without `OPENAI_API_KEY`
when `LLM_PROVIDER=openai`, when the read generation is `openai1536`
(`EMBEDDINGS_PROVIDER=openai` or `EMBEDDINGS_READ_GENERATION=openai1536`), or when the write
generation is `openai1536` or `EMBEDDINGS_DUAL_WRITE=true`
(`validateAiProviderEnvironment` in `src/ai/ai-provider-config.ts`, the `needsOpenAIKey` check). A Bedrock LLM doesn't remove that
need. Skip this step if the staging API sets none of those.

```fish
fly secrets set --stage -a mcp-learncard-staging OPENAI_API_KEY="$OPENAI_API_KEY"
```

Then check the names that landed (names and digests only):

```fish
fly secrets list -a mcp-learncard-staging
```

### 3. Deploy

Pass the non-secret settings as `--env=` flags. Values come from the staging API app (see
Prerequisite C).

```fish
fly deploy . --config services/ai-passport-backend/fly.mcp.staging.toml --app mcp-learncard-staging --env=AWS_ROLE_ARN=YOUR_ROLE_ARN --env=BEDROCK_GUARDRAIL_ID=YOUR_GUARDRAIL_ID --env=BEDROCK_GUARDRAIL_VERSION=YOUR_GUARDRAIL_VERSION --env=QDRANT_HOST=YOUR_QDRANT_HOST --env=QDRANT_PORT=YOUR_QDRANT_PORT --env=QDRANT_HTTPS=YOUR_QDRANT_HTTPS --env=REDIS_PREFIX=YOUR_REDIS_PREFIX --env=QDRANT_PREFIX=YOUR_QDRANT_PREFIX --env=MONGO_DB=YOUR_MONGO_DB
```

Add one `--env=NAME=value` for each embedding setting the staging API sets (`LLM_PROVIDER`,
`EMBEDDINGS_PROVIDER`, `EMBEDDINGS_READ_GENERATION`, `EMBEDDINGS_WRITE_GENERATION`,
`EMBEDDINGS_DUAL_WRITE`, `BEDROCK_EMBEDDINGS_ENABLED`). Leave out any it doesn't set.

If `fly ips list -a mcp-learncard-staging` is empty after the first deploy, allocate addresses
(`fly ips allocate-v4 --shared` and `fly ips allocate-v6`) so the hostname resolves.

### 4. Health check

The Fly check hits `/.well-known/oauth-protected-resource`. Run the same request by hand. The
first call can take a while because machines scale to zero.

```fish
curl -sS --retry 10 --retry-delay 6 --retry-all-errors https://mcp-learncard-staging.fly.dev/.well-known/oauth-protected-resource
# Expect: {"resource":"https://mcp-learncard-staging.fly.dev/","authorization_servers":["https://staging-lca-backend.fly.dev/"],...}

curl -sS -o /dev/null -w '%{http_code}\n' -X POST https://mcp-learncard-staging.fly.dev/ -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
# Expect: 401 (no token)
```

Or run the full unauthenticated smoke:

```fish
env MCP_BASE_URL=https://mcp-learncard-staging.fly.dev EXPECTED_ISSUER=https://staging-lca-backend.fly.dev/ EXPECTED_RESOURCE=https://mcp-learncard-staging.fly.dev/ services/ai-passport-backend/scripts/smoke-mcp.sh
```

### 5. Tool calls (demo account)

Use `demo@learningeconomy.io` on staging. The server only accepts tokens issued by the staging API.

#### 5a. The demo account fixture

The Bedrock and vector checks below only mean something if the demo account has this. The code
reads it from the consent receipt (`src/learncard/consent.ts`):

- A live consent record for the staging contract
  `lc:network:staging.network.learncard.com/trpc:contract:9eade6a7-7181-4509-b805-d26e30a8f7f1`
  (status `live`, not revoked or withdrawn).
- Credential sharing granted in that consent: `terms.read.credentials.sharing` true, or each
  category it shares set to `sharing: true` with an unexpired `shareUntil`. A category that isn't
  shared contributes no credentials.
- At least one credential stored in a shared category, so the receipt has credential URIs. Personal
  fields are optional.
- Vectors for those credentials in the generation the staging API reads (`nova1024v1` by default),
  written by the staging API's ingestion. Coverage is checked in 5d.

With an empty receipt, `get_answer_about_user` returns
"I don't have enough information in your credentials to answer that question." before it reaches the
model or the search (`getAnswerAboutUser` in `src/mcp-server/controllers/get-answer-about-user.ts`,
the empty `credentialUris` and `personalFields` check). Treat that text as a failure here, not a pass.

#### 5b. Connect and call `get_user_context`

1. `npx @modelcontextprotocol/inspector`. Pick transport "Streamable HTTP" and URL `https://mcp-learncard-staging.fly.dev/`.
2. Open Auth Settings and run the Quick OAuth Flow. The client discovers the issuer, registers itself, and sends the browser to the staging LearnCard sign-in.
3. Sign in as `demo@learningeconomy.io` on the staging app and click `Continue as ...`. The browser returns to the inspector with a token.
4. Connect, open Tools, run `get_user_context` with no arguments.

Expect `general_summary` as a string. "Active LearnCard AI consent is required" means the demo
account hasn't granted consent (5a). A backend failure shows "Unable to retrieve ...".

#### 5c. Bedrock: `get_answer_about_user`

```json
{ "question": "What have I learned recently?" }
```

With the 5a fixture, a real answer means the model call ran, so the role trust policy
(Prerequisite B), the Guardrail and the generation model all worked. The model call is not
optional there. "Unable to answer learning question" is a failure. The "I don't have enough
information" text means the fixture is empty, so it proves nothing.

This tool does not prove embeddings or Qdrant. Its search is bounded and swallows every error
except a consent error (`boundedSearch` in the same file), and then answers from the learner
context alone. Run 5d for that path.

#### 5d. Vectors: embeddings and Qdrant

Two checks, neither of which can pass silently.

First, boot. The app runs `assertQdrantPrivacyCapabilities` (and the Mongo and privacy-runtime
checks) before it listens (`src/mcp-server/index.ts`), and exits 1 on failure. So a machine that
passes the step 4 health check reached a Qdrant that meets the privacy requirements. A crash loop shows
in `fly logs -a mcp-learncard-staging` as `service_start_failed`.

Second, run the vector diagnosis inside the app. It is `scripts/diagnose-vector-path.ts`. It reads
consent and vector coverage (a Qdrant read that throws on error), then runs a topic search, which
embeds the query and reads Qdrant, with no error swallowing. It prints one JSON line per step with
counts and error class names only, and exits 1 unless every step passed. It never prints the DID,
credential URIs, or error messages.

Get the demo DID from the token's `sub`. In the inspector, copy the access token, then:

```fish
set -x MCP_SMOKE_TOKEN PASTE_TOKEN_HERE
echo $MCP_SMOKE_TOKEN | jq -R 'split(".")[1] | gsub("-";"+") | gsub("_";"/") | @base64d | fromjson | .sub'
```

Run the diagnosis on the app machine with that DID:

```fish
fly ssh console -a mcp-learncard-staging -C "sh -c 'cd /app/services/ai-passport-backend && bun --conditions=development scripts/diagnose-vector-path.ts DEMO_DID'"
```

Expect `consent`, `coverage` and `search` all `"ok":true` and a final `{"step":"result","ok":true}`.
How to read a failure:

- `consent` fails with `EmptyConsent`: the fixture in 5a is missing.
- `coverage` fails with `NoIndexedCredentials`: the consented credentials have no vectors in the
  generation this app reads. Check the embedding settings in Prerequisite C and the staging API's ingestion.
- Any step fails with an error class name (`TypeError`, `ResponseError`, ...): the Qdrant read or
  the query embedding threw. A missing `OPENAI_API_KEY`, a role without Bedrock embedding access, or a
  wrong `QDRANT_*` value all land here.

The `fly ssh console` form assumes the SSH session sees the app's secrets and `[env]` values and that
the image's working directory is `/app/services/ai-passport-backend` (`Dockerfile.mcp`). If the
script can't find its environment, that is an environment problem, not a vector problem.

#### From the CLI

Claude Code runs the same OAuth flow on `/mcp`:

```fish
claude mcp add --transport http learncard-mcp-staging https://mcp-learncard-staging.fly.dev/
```

With a token copied from the inspector, run the authorized smoke and a raw call:

```fish
set -x MCP_SMOKE_TOKEN PASTE_TOKEN_HERE
env MCP_BASE_URL=https://mcp-learncard-staging.fly.dev EXPECTED_ISSUER=https://staging-lca-backend.fly.dev/ EXPECTED_RESOURCE=https://mcp-learncard-staging.fly.dev/ services/ai-passport-backend/scripts/smoke-mcp.sh

curl -sS -X POST https://mcp-learncard-staging.fly.dev/ -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -H "Authorization: Bearer $MCP_SMOKE_TOKEN" -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_user_context","arguments":{}}}'
```

## Redeploy

From CI: merge to `main` (see [CI deploy](#ci-deploy)), or dispatch the Deploy workflow with target
`staging` and only `deploy-ai-passport-mcp` checked. By hand: rerun step 3 with the same `--env=` values. Code changes need nothing else. After a secret change,
run `fly secrets set -a mcp-learncard-staging NAME="$VALUE"` (it restarts machines), then the health
check. To roll back, find the previous image with `fly releases -a mcp-learncard-staging --image`
and redeploy it:

```fish
fly deploy -a mcp-learncard-staging --image PREVIOUS_IMAGE --config services/ai-passport-backend/fly.mcp.staging.toml --env=AWS_ROLE_ARN=YOUR_ROLE_ARN
```

Pass the same other `--env=` flags as step 3.

## Not included

- No custom domain. A hostname such as `staging.mcp.learncard.ai` needs DNS and a Fly cert, and a matching `MCP_SERVER_URL` edit in the toml.

## CI deploy

The `deploy-ai-passport-mcp-staging` job in `.github/workflows/deploy.yml` deploys
`fly.mcp.staging.toml` to `mcp-learncard-staging`. It is separate from the production job
(`deploy-ai-passport-mcp`, `fly.mcp.toml`, `mcp-learncard`), which it never selects and never
shares an Environment with.

### When it runs

| Trigger                                                         | Runs when                                                                                                       |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| Push to `main`                                                  | repo var `MCP_STAGING_DEPLOY_ENABLED=true`, and Nx marks `ai-passport-backend` affected or `deploy.yml` changed |
| Release commit (`chore(release):`)                              | never                                                                                                           |
| Manual dispatch, target `staging`, `deploy-ai-passport-mcp` set | always (ignores the repo var)                                                                                   |

"Affected" is the same signal the staging API leg uses. It covers everything the image is built
from: `services/ai-passport-backend` (including `Dockerfile.mcp` and `fly.mcp.staging.toml`) and every workspace
package the server imports. The server imports about a hundred files across `src/` and over twenty
workspace packages through `@learncard/init`, `@learncard/mcp`, `@learncard/types` and
`@learncard/didkit-plugin`, so a hand-written path list would miss some. Nx follows the graph. The
workflow file is not in the Nx graph, so the job also checks `git diff` of `deploy.yml` over the same
range. Tests for the affected projects must pass first, like every other leg.

The range does not start at the shared Deploy baseline. It starts at the newest successful Deploy run in
which this job itself succeeded (`scripts/resolve-mcp-staging-range.cjs`). A Deploy that skipped this job,
because the switch was off or nothing was affected, therefore can't mark an MCP change as deployed. With
no earlier successful staging job, or when run history can't be read, the range is the whole tree, so the
first run after you turn the switch on deploys once to catch up. The lookup is bounded to 50 runs. Past
that it also redeploys, which costs one idempotent build. It only runs when the switch is on.

### GitHub setup

Add these. The job fails with the name of whatever is missing, and it never prints a value.

Environment `ai-passport-mcp-staging`:

| Name                                                                                                                                                                              | Kind   | Required                 | Passed as                                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ------------------------ | ---------------------------------------------------------------------------------- |
| `FLY_API_TOKEN`                                                                                                                                                                   | secret | yes                      | Fly token: `fly tokens create deploy -a mcp-learncard-staging`                     |
| `MCP_SMOKE_TOKEN`                                                                                                                                                                 | secret | no                       | Bearer token for the authorized smoke checks (they are skipped without it)         |
| `MCP_AWS_ROLE_ARN`                                                                                                                                                                | var    | yes                      | `AWS_ROLE_ARN` (never the production role)                                         |
| `MCP_BEDROCK_GUARDRAIL_ID`                                                                                                                                                        | var    | yes                      | `BEDROCK_GUARDRAIL_ID`                                                             |
| `MCP_BEDROCK_GUARDRAIL_VERSION`                                                                                                                                                   | var    | yes                      | `BEDROCK_GUARDRAIL_VERSION` (numeric)                                              |
| `MCP_QDRANT_HOST`                                                                                                                                                                 | var    | yes                      | `QDRANT_HOST`                                                                      |
| `MCP_QDRANT_PORT`                                                                                                                                                                 | var    | if set on the app        | `QDRANT_PORT`                                                                      |
| `MCP_QDRANT_HTTPS`                                                                                                                                                                | var    | if set on the app        | `QDRANT_HTTPS`                                                                     |
| `MCP_QDRANT_PREFIX`                                                                                                                                                               | var    | if set on the app        | `QDRANT_PREFIX`                                                                    |
| `MCP_MONGO_DB`                                                                                                                                                                    | var    | if set as env on the app | `MONGO_DB` (leave unset while `MONGO_DB` is a Fly secret; setting both is refused) |
| `MCP_REDIS_PREFIX`                                                                                                                                                                | var    | if set on the app        | `REDIS_PREFIX`                                                                     |
| `MCP_LLM_PROVIDER`, `MCP_EMBEDDINGS_PROVIDER`, `MCP_EMBEDDINGS_READ_GENERATION`, `MCP_EMBEDDINGS_WRITE_GENERATION`, `MCP_EMBEDDINGS_DUAL_WRITE`, `MCP_BEDROCK_EMBEDDINGS_ENABLED` | var    | if set on the app        | the same name without `MCP_`                                                       |

Repo variable `MCP_STAGING_DEPLOY_ENABLED=true` turns on the push trigger. Leave it unset and nothing
deploys on push; dispatch still works.

The issuer (`DOMAIN`), the resource URL (`MCP_SERVER_URL`), the app URL and the service identity come from
`fly.mcp.staging.toml`, so they are not variables. The smoke test checks the issuer and resource from the
same file.

### Why these are variables

flyctl builds a machine's env from the toml `[env]` plus the `--env` flags of that one deploy
(`appconfig/machines.go`: `mConfig.Env = lo.Assign(c.Env)`; `deploy.go` merges `--env` into the config). A deploy
without the flags drops whatever an earlier `--env` deploy set. So the job passes every non-secret setting
on every deploy, from the Environment vars above, the same way the staging API leg passes its `AIP_*` vars.

A guard stops the job before it ships anything if the live app has a machine env key that the toml and the
Environment vars don't cover. It names the key and asks you to add the var. It also stops if a Fly secret
has the name of a value the job passes, because the secret would win. `QDRANT_API_KEY` is never passed, so
it stays a Fly secret. `MONGO_DB` can be a secret (leave `MCP_MONGO_DB` unset) or an env value (set
`MCP_MONGO_DB`, which is what the manual runbook does). `AWS_WEB_IDENTITY_TOKEN_FILE` is not checked: Fly init sets
it when `AWS_ROLE_ARN` is set.

Production values are refused: the production app and role ARN, and the production issuer and resource URL.
