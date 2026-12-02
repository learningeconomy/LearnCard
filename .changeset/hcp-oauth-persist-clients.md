---
'@learncard/network-brain-service': patch
---

HCP OAuth keeps dynamically registered clients in the HCP store (Neo4j `HcpV1OAuthClient`), so an AS restart no longer turns a registered client into `invalid_client`. Pending authorizations and codes stay in memory. Every `invalid_client` response now carries an `error_description` telling the client to register again.
