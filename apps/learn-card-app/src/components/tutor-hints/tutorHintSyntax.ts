/**
 * Tutor hint annotations (LC-2477).
 *
 * The tutor marks a term or acronym with a structured annotation in its Markdown:
 *
 *     {{NTT|Number Theoretic Transform, an integer version of the FFT.}}
 *
 * Data shape: `{ term: string; definition: string }`.
 *
 * `{{` / `}}` are not Markdown syntax, and the streaming Markdown healer (remend, used by
 * Streamdown) leaves them alone, unlike `[t](hint:...)` or `[[t|d]]`, which it rewrites into
 * incomplete links mid-stream. The first `|` separates the term from the definition.
 */

export interface TutorHintAnnotation {
    term: string;
    definition: string;
}

export const TUTOR_HINT_TAG = 'tutor-hint';
export const TUTOR_HINT_DEFINITION_ATTR = 'data-definition';

export const MAX_TUTOR_HINT_TERM_LENGTH = 60;
export const MAX_TUTOR_HINT_DEFINITION_LENGTH = 240;

const OPEN = '{{';
const CLOSE = '}}';

// Complete annotation on one line. Term and definition can't contain braces.
const COMPLETE_ANNOTATION = /\{\{([^{}|\n]+)\|([^{}\n]+)\}\}/g;

const normalize = (value: string): string => value.replace(/\s+/g, ' ').trim();

const capDefinition = (definition: string): string => {
    const chars = Array.from(definition);
    if (chars.length <= MAX_TUTOR_HINT_DEFINITION_LENGTH) return definition;
    return `${chars
        .slice(0, MAX_TUTOR_HINT_DEFINITION_LENGTH - 1)
        .join('')
        .trimEnd()}…`;
};

/** Validate and normalize a candidate annotation. Returns null when it isn't a usable hint. */
export const toTutorHint = (rawTerm: string, rawDefinition: string): TutorHintAnnotation | null => {
    const term = normalize(rawTerm);
    const definition = normalize(rawDefinition);
    if (!term || !definition) return null;
    if (Array.from(term).length > MAX_TUTOR_HINT_TERM_LENGTH) return null;
    return { term, definition: capDefinition(definition) };
};

/**
 * Split Markdown into code and non-code spans so annotations inside inline code or fenced
 * code blocks are left alone.
 */
const splitCodeSpans = (source: string): Array<{ text: string; code: boolean }> => {
    const spans: Array<{ text: string; code: boolean }> = [];
    const lines = source.split(/(?<=\n)/);
    let fence: string | null = null;
    let buffer = '';
    let bufferCode = false;
    const flush = () => {
        if (buffer) spans.push({ text: buffer, code: bufferCode });
        buffer = '';
    };

    for (const line of lines) {
        const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
        if (fence !== null) {
            buffer += line;
            if (
                fenceMatch &&
                fenceMatch[1][0] === fence[0] &&
                fenceMatch[1].length >= fence.length
            ) {
                fence = null;
            }
            continue;
        }
        if (fenceMatch) {
            flush();
            bufferCode = true;
            fence = fenceMatch[1];
            buffer += line;
            continue;
        }
        // Inline code within the line.
        const inline = /(`+)([\s\S]*?)\1/g;
        let last = 0;
        for (const m of line.matchAll(inline)) {
            if (bufferCode) {
                flush();
                bufferCode = false;
            }
            buffer += line.slice(last, m.index);
            flush();
            spans.push({ text: m[0], code: true });
            last = m.index! + m[0].length;
        }
        if (bufferCode && last === 0) {
            buffer += line;
            continue;
        }
        if (bufferCode) {
            flush();
            bufferCode = false;
        }
        buffer += line.slice(last);
    }
    flush();
    return spans;
};

const escapeHtmlInAnnotations = (text: string): string =>
    text.replace(/\{\{[^{}\n]*\}\}/g, match => match.replace(/</g, '&lt;').replace(/>/g, '&gt;'));

/**
 * Handle a trailing, still-streaming annotation at the very end of the text.
 * Shows only the term (plain) so partial syntax never flashes. Once the closing `}}`
 * arrives, the complete annotation renders as a hint.
 */
const hideTrailingPartial = (text: string): string => {
    const open = text.lastIndexOf(OPEN);
    if (open === -1) return text;
    const tail = text.slice(open + OPEN.length);
    if (tail.includes(CLOSE) || tail.includes('\n') || tail.includes('{')) return text;
    // Only treat it as a partial annotation if it looks like one: short, single line.
    if (tail.length > MAX_TUTOR_HINT_TERM_LENGTH + MAX_TUTOR_HINT_DEFINITION_LENGTH + 1)
        return text;
    const pipe = tail.indexOf('|');
    const visibleTerm = pipe === -1 ? tail : tail.slice(0, pipe);
    if (Array.from(visibleTerm).length > MAX_TUTOR_HINT_TERM_LENGTH) return text;
    return text.slice(0, open) + visibleTerm;
};

/**
 * Prepare tutor Markdown for rendering:
 * - escape raw HTML inside complete annotations, so `<img ...>` in a definition stays text
 *   and can't split the annotation across Markdown nodes
 * - hide a trailing partial annotation, only while the tutor message is streaming
 * Code spans and fenced code blocks are untouched.
 */
export interface PrepareTutorHintOptions {
    /**
     * True only for the live tutor message that is still streaming. Hides a trailing partial
     * annotation. Finished replies and learner messages leave the text as written.
     */
    streaming?: boolean;
}

export const prepareTutorHintMarkdown = (
    source: string,
    { streaming = false }: PrepareTutorHintOptions = {}
): string => {
    if (!source.includes(OPEN)) return source;
    const spans = splitCodeSpans(source);
    let result = '';
    spans.forEach((span, index) => {
        if (span.code) {
            result += span.text;
            return;
        }
        let text = escapeHtmlInAnnotations(span.text);
        const isLast = index === spans.length - 1;
        if (streaming && isLast) text = hideTrailingPartial(text);
        result += text;
    });
    return result;
};

interface MdastNode {
    type: string;
    value?: string;
    children?: MdastNode[];
    data?: { hName?: string; hProperties?: Record<string, unknown> };
}

const SKIPPED_PARENTS = new Set(['inlineCode', 'code', 'link', 'linkReference', 'html']);

const splitTextNode = (value: string): MdastNode[] | null => {
    const out: MdastNode[] = [];
    let last = 0;
    for (const match of value.matchAll(COMPLETE_ANNOTATION)) {
        const hint = toTutorHint(match[1], match[2]);
        if (!hint) continue;
        const start = match.index!;
        if (start > last) out.push({ type: 'text', value: value.slice(last, start) });
        out.push({
            type: 'tutorHint',
            data: {
                hName: TUTOR_HINT_TAG,
                hProperties: { dataDefinition: hint.definition },
            },
            children: [{ type: 'text', value: hint.term }],
        });
        last = start + match[0].length;
    }
    if (out.length === 0) return null;
    if (last < value.length) out.push({ type: 'text', value: value.slice(last) });
    return out;
};

const walk = (node: MdastNode): void => {
    if (!node.children || SKIPPED_PARENTS.has(node.type)) return;
    for (let i = 0; i < node.children.length; i += 1) {
        const child = node.children[i];
        if (child.type === 'text' && typeof child.value === 'string') {
            const replacement = splitTextNode(child.value);
            if (replacement) {
                node.children.splice(i, 1, ...replacement);
                i += replacement.length - 1;
            }
            continue;
        }
        walk(child);
    }
};

/** Remark plugin: turn complete `{{term|definition}}` text into `<tutor-hint>` elements. */
export const remarkTutorHints = () => (tree: MdastNode) => {
    walk(tree);
};
