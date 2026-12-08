# Staging MCP server (mcp-learncard-staging)

A second Fly app that runs the same image as production `mcp-learncard`, pointed at staging
backends. Config: `fly.mcp.staging.toml`. Everything here is manual. No CI job deploys this app,
and `deploy.yml` does not read this file.

Production is untouched: different app, different toml, different issuer.

## What it points at

| Setting                     | Staging value                                                                                 | Source                                                           |
| --------------------------- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Fly app                     | `mcp-learncard-staging`                                                                       | this PR                                                          |
| Resource (`MCP_SERVER_URL`) | `https://mcp-learncard-staging.fly.dev/`                                                      | this PR (Fly hostname; no DNS change)                            |
| Issuer (`DOMAIN`)           | `https://staging-lca-backend.fly.dev/` (staging AI Passport API)                              | `apps/learn-card-app/environments/learncard/config.staging.json` |
| LearnCard Network (brain)   | `https://staging.network.learncard.com/trpc`                                                  | `ENVIRONMENTS.md`, `config.staging.json`                         |
| LearnCloud                  | `https://staging.cloud.learncard.com/trpc`                                                    | `ENVIRONMENTS.md`, `config.staging.json`                         |
| Service DID                 | `did:web:staging.network.learncard.com:users:learn-cloud`                                     | `ENVIRONMENTS.md`                                                |
| Consent contract            | `lc:network:staging.network.learncard.com/trpc:contract:9eade6a7-7181-4509-b805-d26e30a8f7f1` | `ENVIRONMENTS.md`                                                |

The MCP server verifies bearer tokens with `JWT_SECRET`, and the staging API issues them. So the
staging MCP app must share the staging API app's `JWT_SECRET`, `SEED`, `AI_PRIVACY_KEY`,
`MONGO_URI`, Redis and Qdrant. Never use production values. Copy values out of band (Infisical or
the staging API's own secret store) and never paste them into tickets, chat, or CI logs.

## Variables

Non-secret, in `fly.mcp.staging.toml` `[env]`: `AWS_REGION`, `DOMAIN`, `MCP_SERVER_URL`,
`LEARNCARD_NETWORK_URL`, `LEARNCARD_CLOUD_URL`, `LEARNCARD_DID_WEB`, `LEARNCARD_CONTRACT_URI`.

Non-secret, passed with `--env` at deploy time because they differ per environment and are not
in git. Copy them from the staging API app (`fly config show -a <staging API app>`):

- `AWS_ROLE_ARN`: staging privacy-runtime role. Never the production role from `fly.toml`.
- `BEDROCK_GUARDRAIL_ID`, `BEDROCK_GUARDRAIL_VERSION`: staging Guardrail. Version must be numeric, not `DRAFT`.
- `QDRANT_HOST`, `QDRANT_PORT`, `QDRANT_HTTPS`: the staging API's Qdrant endpoint.
- `REDIS_PREFIX`, `QDRANT_PREFIX`: must equal the staging API's prefixes. The code default is `default`.

Fly secrets (names only). Required to boot:

- `MONGO_URI`
- `SEED`
- `JWT_SECRET`
- `AI_PRIVACY_KEY`
- `REDIS_HOST`
- `REDIS_PORT`
- `AWS_WEB_IDENTITY_TOKEN_FILE` (the path to the Fly web-identity token file, not a token)

Secrets that apply only if the staging API uses them: `REDIS_PASSWORD`, `QDRANT_API_KEY`,
`SENTRY_DSN`, `OPENAI_API_KEY` (only with `LLM_PROVIDER=openai`; the default is Bedrock).

Do not set `DOMAIN`, `MCP_SERVER_URL`, `QDRANT_*`, `REDIS_PREFIX` or `AWS_BEARER_TOKEN_BEDROCK` as
Fly secrets. A secret wins over `[env]` and `--env`, and the app would run a different value than the one
you read.

## Runbook

Run from the monorepo root. Needs `fly auth login` and an org that may create apps.

### 1. Create the app

```sh
fly apps create mcp-learncard-staging --org <org>
```

### 2. Set the secrets

Export each value from your secret manager into the shell first. `--stage` writes them without
restarting anything. The command prints names, not values.

```sh
fly secrets set --stage -a mcp-learncard-staging \
  MONGO_URI="$MONGO_URI" \
  SEED="$SEED" \
  JWT_SECRET="$JWT_SECRET" \
  AI_PRIVACY_KEY="$AI_PRIVACY_KEY" \
  REDIS_HOST="$REDIS_HOST" \
  REDIS_PORT="$REDIS_PORT" \
  AWS_WEB_IDENTITY_TOKEN_FILE="$AWS_WEB_IDENTITY_TOKEN_FILE"

# Only if the staging API app has them:
fly secrets set --stage -a mcp-learncard-staging \
  REDIS_PASSWORD="$REDIS_PASSWORD" QDRANT_API_KEY="$QDRANT_API_KEY" SENTRY_DSN="$SENTRY_DSN"

fly secrets list -a mcp-learncard-staging   # names and digests only
```

### 3. Deploy

```sh
fly deploy . \
  --config services/ai-passport-backend/fly.mcp.staging.toml \
  --app mcp-learncard-staging \
  --env "AWS_ROLE_ARN=$STAGING_AWS_ROLE_ARN" \
  --env "BEDROCK_GUARDRAIL_ID=$STAGING_GUARDRAIL_ID" \
  --env "BEDROCK_GUARDRAIL_VERSION=$STAGING_GUARDRAIL_VERSION" \
  --env "QDRANT_HOST=$QDRANT_HOST" \
  --env "QDRANT_PORT=$QDRANT_PORT" \
  --env "QDRANT_HTTPS=$QDRANT_HTTPS" \
  --env "REDIS_PREFIX=$REDIS_PREFIX" \
  --env "QDRANT_PREFIX=$QDRANT_PREFIX"
```

If `fly ips list -a mcp-learncard-staging` is empty after the first deploy, allocate addresses
(`fly ips allocate-v4 --shared` and `fly ips allocate-v6`) so the hostname resolves.

### 4. Health check

The Fly check hits `/.well-known/oauth-protected-resource`. Run the same request by hand. The
first call can take a while because machines scale to zero.

```sh
curl -sS --retry 10 --retry-delay 6 --retry-all-errors \
  https://mcp-learncard-staging.fly.dev/.well-known/oauth-protected-resource
# Expect: {"resource":"https://mcp-learncard-staging.fly.dev/","authorization_servers":["https://staging-lca-backend.fly.dev/"],...}

curl -sS -o /dev/null -w '%{http_code}\n' -X POST https://mcp-learncard-staging.fly.dev/ \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}'
# Expect: 401 (no token)
```

Or run the full unauthenticated smoke:

```sh
MCP_BASE_URL=https://mcp-learncard-staging.fly.dev \
EXPECTED_ISSUER=https://staging-lca-backend.fly.dev/ \
EXPECTED_RESOURCE=https://mcp-learncard-staging.fly.dev/ \
services/ai-passport-backend/scripts/smoke-mcp.sh
```

### 5. One real tool call (demo account)

Use `demo@learningeconomy.io` on staging. The server only accepts tokens issued by the staging API.

1. `npx @modelcontextprotocol/inspector`. Pick transport "Streamable HTTP" and URL `https://mcp-learncard-staging.fly.dev/`.
2. Open Auth Settings and run the Quick OAuth Flow. The client discovers the issuer, registers itself, and sends the browser to the staging LearnCard sign-in.
3. Sign in as `demo@learningeconomy.io` on the staging app and click `Continue as ...`. The browser returns to the inspector with a token.
4. Connect, open Tools, run `get_user_context` with no arguments.

Expect `general_summary` as a string, or the "Active LearnCard AI consent is required" message if
the demo account has not granted LearnCard AI consent on staging. Both prove the token, the
Fly app, and the staging backends are wired. A backend failure shows "Unable to retrieve ...".

Same thing from the CLI with Claude Code (it runs the same OAuth flow on `/mcp`):

```sh
claude mcp add --transport http learncard-mcp-staging https://mcp-learncard-staging.fly.dev/
```

With a token copied from the inspector, run the authorized smoke and a raw call:

```sh
export MCP_SMOKE_TOKEN=<token from the inspector>
MCP_BASE_URL=https://mcp-learncard-staging.fly.dev \
EXPECTED_ISSUER=https://staging-lca-backend.fly.dev/ \
EXPECTED_RESOURCE=https://mcp-learncard-staging.fly.dev/ \
services/ai-passport-backend/scripts/smoke-mcp.sh

curl -sS -X POST https://mcp-learncard-staging.fly.dev/ \
  -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -H "Authorization: Bearer $MCP_SMOKE_TOKEN" \
  -d '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_user_context","arguments":{}}}'
```

## Redeploy

Rerun step 3 with the same `--env` values. Code changes need nothing else. After a secret
change, run `fly secrets set -a mcp-learncard-staging NAME="$VALUE"` (it restarts machines),
then the health check. To roll back, find the previous image with
`fly releases -a mcp-learncard-staging --image` and redeploy it with
`fly deploy -a mcp-learncard-staging --image <image> --config services/ai-passport-backend/fly.mcp.staging.toml` plus the same `--env` flags.

## Not included

- No CI deploy and no auto-deploy. The `ai-passport-mcp-staging` leg in `deploy.yml` stays off (`MCP_DEPLOY_ENABLED` unset) and uses `fly.mcp.toml`, which bakes in production AWS and network defaults.
- No custom domain. A hostname such as `staging.mcp.learncard.ai` needs DNS and a Fly cert, and a matching `MCP_SERVER_URL` edit in the toml.
