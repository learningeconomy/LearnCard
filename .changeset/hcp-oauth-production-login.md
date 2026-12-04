---
'@learncard/network-brain-service': minor
'learn-card-app': minor
'learn-card-base': patch
---

Let MCP hosts sign in to HCP in production (LC-2464). The brain gets an `hcpAuth` Lambda that serves an OAuth authorization server and the MCP endpoint on each `auth.<tenant>` host listed in `HCP_OAUTH_TENANTS` (none by default). Access tokens are ES256 `at+jwt` signed by a KMS key, with a JWKS published from its public key. Clients can identify themselves with a Client ID Metadata Document URL, or register dynamically while `HCP_OAUTH_DCR_ENABLED` is on. Pending sign-ins and codes live in Redis. Rotating refresh tokens are stored hashed in Neo4j: a new refresh token is handed out only once its rotation has committed, a retried refresh within 30 seconds gets the same answer while the grant is still live, other reuse revokes that token family, and refresh never outlives the grant. A retried refresh within that window only gets the cached pair when it asks for the same scope; otherwise it is `invalid_scope`. CIMD fetches refuse `client_id` URLs whose host is a special-use IP literal before connecting. A tenant record must be an `auth.<tenant>` host with its MCP endpoint at `/mcp` and an https consent origin. The app adds a `/connect-app` consent page where the person picks 1, 4 (the default) or 24 hours, or opts in separately to ongoing access.
