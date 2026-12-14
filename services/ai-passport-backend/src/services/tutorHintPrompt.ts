/**
 * Prompt guidance for inline tutor hints (LC-2477).
 *
 * The tutor marks a term or acronym the learner may not know with the annotation
 * `{{term|short definition}}`. The AI Sessions chat renders it as a subtly marked term
 * with a small definition popover. Shared by the first module of a planned session and by
 * every later tutor turn.
 */
export const TUTOR_HINT_GUIDANCE = `Inline hints: mark a term or acronym the learner might not know so they can read a short definition right there, without breaking the conversation. Write it as {{term|short definition}}, for example "fast polynomial multiplication via the {{NTT|Number Theoretic Transform, an integer version of the Fast Fourier Transform.}}".
Rules for hints:
- In most messages that introduce a specialized term or acronym (jargon, a named theorem, an abbreviation like NTT or RSA), add a hint for it. Skip hints only when the message has no such term.
- Only hint genuinely unfamiliar terms or acronyms. Never hint common words.
- Hint a term only the first time it appears in the conversation.
- Keep the definition short and plain: one sentence, under 25 words, no markdown, no braces, no "|" character.
- Use at most 2 hints per message.
- Never hint a term the learner just used correctly.
- Put the annotation inline in the sentence, on one line. Don't put hints in code blocks, tables, or math.`;
