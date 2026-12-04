---
'learn-card-app': patch
'ai-passport-backend': patch
---

Add inline tutor hints to AI Sessions. The tutor can mark an unfamiliar term or acronym as `{{term|short definition}}`, and the chat renders it as a subtly marked term with a small definition popover that opens on hover, keyboard focus, or tap. Hints are parsed in tutor output only, the incomplete-annotation cleanup runs only while the tutor message is streaming, Streamdown's default Markdown plugins (tables, strikethrough, task lists) are kept, and the popover renders inside the session modal's overlay so it appears above the modal.
