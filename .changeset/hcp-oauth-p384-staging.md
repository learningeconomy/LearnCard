---
'@learncard/network-brain-service': patch
---

HCP OAuth now signs with ES384 on a P-384 KMS key (was ES256 on P-256): the JWKS publishes `crv: P-384`, verifiers accept only ES384, and the KMS signer requires an `ECC_NIST_P384` key with `ECDSA_SHA_384`. The CloudFormation key gets a new logical ID (`HcpOAuthSigningKeyP384`) because KeySpec cannot change in place; the alias name is unchanged. The official LearnCard staging deploy now serves the HCP OAuth AS on `auth.staging.network.learncard.com` (a second custom domain on the same HTTP API, consent on `https://staging.learncard.ai`). It is opt-in through `HCP_OAUTH_DEPLOYMENT=learncard-staging`, which only that deploy sets; other dev, Docker and self-hosted deploys map no auth host and keep their own HCP config, and `bun run hcp:oauth-smoke <base URL>` checks a deployed tenant host.
