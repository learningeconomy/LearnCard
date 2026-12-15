---
'learn-card-app': minor
'learn-card-base': minor
---

Each connected app in Privacy & data now opens its own page (LC-2462) at `/privacy-and-data/apps/:id`. The page shows what the app can see (the eight Your info areas, with the ones the app didn't ask for turned off, plus LearnCard credential categories) and what it can add (per category: Suggest only, or Off when not required), and each change saves at once. It keeps the app's expiry as it was. Stop sharing asks first, then withdraws consent and goes back to Privacy & data. The grant-edit modal and the unused Manage Data Sharing modal are removed; rows that need review still open the review flow. On the page, the "Review who receives your data" step shows once per visit for the same audience, and cancelling it reverts the change without an error. `learn-card-base`: `useUpdateTerms` takes an optional `reviewAudience` to replace that step, and its input an optional `onSubmitted` that gets the terms as written (shared credential URIs filled in); other callers are unchanged.
