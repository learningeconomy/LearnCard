---
'@learncard/network-brain-service': minor
'learn-card-base': minor
'learn-card-app': minor
---

HCP v1: a person can add a credential they hold to My info (LC-2419). The brain verifies the credential and that it was issued to them, picks the category from the credential's own type, and adds one person-declared entry with no credential in its evidence. Adding the same credential twice returns the first entry. A revoked credential withdraws its entry before any agent reads it, a suspended one shows a banner with Remove, and deleting the credential from the wallet withdraws its entry. My info suggests credentials from the wallet behind a banner and adds nothing until the person picks Add. Writes now reject `role: content` evidence and drop any client `verification` (Draft 3 §4.2.2), and discovery declares the credential category.
