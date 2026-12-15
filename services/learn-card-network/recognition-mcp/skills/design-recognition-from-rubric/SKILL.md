---
name: design-recognition-from-rubric
description: Turn an organization’s rubric, competency framework, or progression ladder into badge designs. Use when asked to create badges for one or more levels, preview a badge, or make designs available to award.
---

# Design recognition from a rubric

Use the organization’s rubric as the source of truth. Identify the requested levels and cite each level by title and section, page, or link. Ask for the rubric if it is missing. If a level is ambiguous, draft the parts the source supports and flag what the rubric owner needs to clarify.

For each distinct level, propose:

- **Badge name and description** that explain what the person demonstrated.
- **Award criteria** expressed as observable actions or outcomes, with evidence a reviewer can check and the distinction from adjacent levels. Preserve any threshold the rubric sets. Flag any suggested threshold for review.
- **Skill alignment** using the organization’s skill names and identifiers when supplied. Label inferred alignments as suggestions.
- **Imagery guidance** using a simple symbol tied to the achievement, readable contrast, and a short text alternative. Use the organization’s approved assets when supplied.

Compare proposals with any existing templates the user supplies. When available, `list_recognition_templates` can identify templates visible to the current grant. Follow `nextCursor` even across empty pages. Treat similar names as candidates and compare criteria when available before recommending reuse. State the limits of the comparison if visibility or details are incomplete.

## Show designs and make them available

- Present the proposals in chat with source citations, reuse suggestions, and targeted questions about unresolved criteria or alignments. When badge authoring tools are available, use `preview_recognition_template` to show a requested design before saving it.
- Ask for one clear confirmation covering the designs the author wants to make available. For example, “Should I make these three badges available to award?” A reply such as “Looks good. Make all three available” covers saving and publishing the three designs shown. The author can also ask to save designs for later.
- For each confirmed design that needs saving, call `draft_recognition_template`, then use its exact returned `boostId` with `publish_recognition_template` if the author confirmed publication. Set `lock` only if the author explicitly wants the design locked. Keep tool calls and IDs in the background.
- Describe the result in plain language. Use “Saved for later” for `DRAFT`, “Ready to award and still editable” for `PROVISIONAL`, and “Ready to award and locked” for `LIVE`. Making a badge available lets people nominate recipients separately. If some operations failed, say which badges succeeded and which need attention.

## Example

A synthetic “Incident response, Level 2” rubric requires independent triage, an escalation when the runbook threshold is reached, and a documented handoff. A proposal might name the badge **Incident Triage**, cite the Level 2 section, and list a completed incident timeline, an escalation decision referencing the threshold, and a written handoff with next actions as evidence.
