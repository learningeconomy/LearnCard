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
`QDRANT_PREFIX`, `REDIS_PREFIX`, `MONGO_DB`, or `AWS_BEARER_TOKEN_BEDROCK` as Fly secrets.
A secret wins over `[env]` and `--env`, and the app would run a different value than the one you read.
`QDRANT_API_KEY` is the one Qdrant setting that is a secret.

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

```sh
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
  --env "QDRANT_PREFIX=$QDRANT_PREFIX" \
  --env "MONGO_DB=$MONGO_DB"
```

Add one `--env "NAME=value"` for each embedding setting the staging API sets (`LLM_PROVIDER`,
`EMBEDDINGS_PROVIDER`, `EMBEDDINGS_READ_GENERATION`, `EMBEDDINGS_WRITE_GENERATION`,
`EMBEDDINGS_DUAL_WRITE`, `BEDROCK_EMBEDDINGS_ENABLED`). Leave out any it doesn't set.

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

Then run a Bedrock-backed tool, because `get_user_context` can pass without touching Bedrock.
`get_answer_about_user` calls the model and the embeddings, so it proves the role trust policy, the
Guardrail and the Qdrant collection:

```json
{ "question": "What have I learned recently?" }
```

Expect a text answer. An error, or "Unable to answer learning question", points at the role trust
(see Prerequisite B), the Guardrail, the embedding settings, or Qdrant. `fly logs -a mcp-learncard-staging`
shows which.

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
