---
'@learncard/network-brain-service': patch
---

Send SMS through Twilio's Messages API with `fetch` instead of the `twilio` SDK. This is the same request the SDK made (URL, form fields, basic auth), and the same error is thrown on failure. The SDK added about 3 MB to the brain Lambda bundle, which was parsed on every cold start (about 50 ms of local init).
