---
"@learncard/network-brain-service": patch
---

fix(hcp): MCP clients can find the purpose and categories their grant reads

- A grant from OAuth sign-in reads for `https://learncard.com/hcp/purposes/app-access`, and MCP clients had no way to learn that, so every guessed purpose was refused. The `hcp_queryContext` and `hcp_getEntry` schemas now name it, and say categories are ids like `general_preferences`, not OAuth scopes.
- New `hcp://grant` MCP resource: HCP "read own grant" (Draft 3 §5.2.6), the Core grant narrowed to the token's scopes, with its purpose codes and category ids.
- Every `scope-denied` tool result now points at `hcp://grant`. The text is the same for every refusal, so it still never says which bound was crossed or whether an entry exists (§5.5).
- `/.well-known/hcp-configuration` and the initialize extension pointed at `/mcp/mcp` and `/mcp/.well-known/...` on tenants whose resource is the `/mcp` URL; they now name routes that exist.
