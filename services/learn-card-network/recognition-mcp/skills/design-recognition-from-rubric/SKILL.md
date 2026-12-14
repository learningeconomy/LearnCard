---
name: design-recognition-from-rubric
description: Turn an organization’s rubric, competency framework, or progression ladder into badge proposals for review. Use when asked to design recognition criteria for one or more rubric levels.
---

# Design recognition from a rubric

Use the organization’s rubric as the source of truth. Identify the requested levels and cite each level by title and section, page, or link. Ask for the rubric if it is missing. If a level is ambiguous, draft the parts the source supports and flag what the rubric owner needs to clarify.

For each distinct level, propose:

- **Badge name and description** that explain what the person demonstrated.
- **Award criteria** expressed as observable actions or outcomes, with evidence a reviewer can check and the distinction from adjacent levels. Preserve any threshold the rubric sets. Flag any suggested threshold for review.
- **Skill alignment** using the organization’s skill names and identifiers when supplied. Label inferred alignments as suggestions.
- **Imagery guidance** using a simple symbol tied to the achievement, readable contrast, and a short text alternative. Use the organization’s approved assets when supplied.

Compare proposals with any existing templates the user supplies. When available, `list_recognition_templates` can identify templates visible to the current grant. Follow `nextCursor` even across empty pages. Treat similar names as candidates and compare criteria when available before recommending reuse. State the limits of the comparison if visibility or details are incomplete.

Present the proposals in chat for review, including source citations, reuse suggestions, and targeted questions about unresolved criteria or alignments.

## Example

A synthetic “Incident response, Level 2” rubric requires independent triage, an escalation when the runbook threshold is reached, and a documented handoff. A proposal might name the badge **Incident Triage**, cite the Level 2 section, and list a completed incident timeline, an escalation decision referencing the threshold, and a written handoff with next actions as evidence.
