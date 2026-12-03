---
'@learncard/network-brain-service': patch
---

HCP OAuth spec and client compatibility: an empty or missing `scope` now defaults to the minimal read set (`hcp:general_preferences:read`) instead of every supported scope; loopback redirect URIs (127.0.0.1, [::1], localhost) match on any port (RFC 8252 §7.3) with scheme, host, path and query still exact; authorization responses and error redirects carry `iss` (RFC 9207) and AS metadata advertises `authorization_response_iss_parameter_supported`; every 401/403 Bearer challenge names `scope`; AS metadata drops the non-standard `require_resource`.
