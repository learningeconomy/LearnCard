---
'@learncard/network-brain-service': minor
'learn-card-app': minor
'learn-card-base': minor
---

The person now picks how long an app can use their info when it connects through Consent Flow (LC-2462): 1 hour (the default for an MCP sign-in), 4 hours, 24 hours, or until they stop sharing. The pick goes to `hcp.v1.grants.create` as `duration` and the grant lasts that long: once it passes, every call and refresh is refused, and "until you stop sharing" is a persistent grant with no expiry. A contract's `hcp.duration` is now the longest a person may pick; an MCP host's sign-in contract offers up to `ongoing` instead of a fixed 4 hours. Without `duration`, a contract grant still gets the contract's own duration. Continue (signing in again with saved terms) shows the picker too. `learn-card-base/hcp/grantDuration` and the app's `GrantDurationPicker` hold the options, labels, default and expiry math for reuse.
