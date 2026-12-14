---
'@learncard/types': minor
'@learncard/network-brain-service': minor
'learn-card-app': minor
'learn-card-base': minor
---

MCP sign-in to HCP now goes through ConsentFlow (LC-2461). When a host such as Claude Code signs in, the brain finds or creates that client's own ConsentFlow contract (`hcp.v1.oauth.contract`), and the app shows the standard ConsentFlow confirmation with category toggles, purpose and duration in place of the duration picker. Accepting creates the person's terms and a grant from them; `hcp.v1.oauth.approveFromTerms` then completes the sign-in for that grant. The token's scope is everything the host asked for and the live grant decides each call, so narrowing or withdrawing the terms in Privacy & data takes effect on the next MCP call and refresh, and a category the host asked for but the person left off at sign-in works on the same token once it is switched on. A requested write stays a write (suggest-write) and is never turned into a read. `ConsentFlowContractHcp` accepts `write` in `actions` and an optional `categoryActions`. HCP now reads a blank ConsentFlow terms expiry as no expiry, as ConsentFlow does, so saving edited terms in Privacy & data no longer cuts an HCP app off. Privacy & data counts and lists the HCP categories an app can read. The contract owner is a private service profile whose ID prefix `hcp-oauth-` is now reserved. `learn-card-base` replaces `useHcpOAuthApprove` with `useHcpOAuthContract` and `useHcpOAuthApproveFromTerms`. The HCP E2E stack ports can be moved with `HCP_E2E_*_PORT`.
