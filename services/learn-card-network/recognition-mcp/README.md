# Recognition MCP

The draft-only Recognition MCP app uses `@learncard/mcp` for Streamable HTTP and OAuth discovery. It exposes `list_recognition_templates` and `draft_recognition`. Listing returns the published badge templates a grant can use. A draft expires after an hour.

## Host integration

Mount `createRecognitionMcpApp` at the root of a dedicated Recognition origin. Configure the canonical issuer URL published by the authorization server and the exact audience advertised by Recognition. Provide a verifier for the issuer's access tokens and a live lookup from OAuth subject and client to their Recognition grant. Use the `recognition:draft` OAuth scope for these tools. Configure the upstream authorization server to enforce the resource and client policy at token exchange.

Use `createRecognitionBrain` with the Brain tRPC URL and a server-owned lookup for the dedicated Brain API token corresponding to the grant and OAuth client. Brain rechecks the token, template ownership, and permissions. The MCP OAuth bearer stays on the MCP resource. Keep credentials in the host's credential store.

The host composition, production OAuth issuer, and grant provisioning are deployment work. This package supplies the app factory and its typed Brain adapter. Badge approval and issuance are follow-on work.

## Verification

Run `bunx nx run recognition-mcp:test` and `bunx nx run recognition-mcp:typecheck` after installing the workspace dependencies. The tests exercise the app and the Brain client over loopback HTTP with fixture credentials.
