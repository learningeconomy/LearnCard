---
"ai-passport-backend": patch
---

Skip dependency lifecycle scripts in the AI Passport API Docker build stage so a cold Bun cache can't fail the staging deploy at mongodb-memory-server's postinstall.
