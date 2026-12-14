import React, { useMemo } from 'react';
import { Streamdown, defaultRemarkPlugins, type Components } from 'streamdown';
import { createCodePlugin } from '@streamdown/code';
import { math } from '@streamdown/math';

import TutorHint from '../../../tutor-hints/TutorHint';
import {
    prepareTutorHintMarkdown,
    remarkTutorHints,
    TUTOR_HINT_TAG,
} from '../../../tutor-hints/tutorHintSyntax';

import 'katex/dist/katex.min.css';

interface MarkdownRendererProps {
    children?: string | null;
    /**
     * Parse `{{term|definition}}` tutor hint annotations. Enable only for tutor output;
     * learner messages and other content keep the text literal. Defaults to false.
     */
    tutorHints?: boolean;
    /**
     * True only for the live tutor message that is still streaming. Hides a trailing partial
     * annotation until it completes. Ignored unless `tutorHints` is set.
     */
    streaming?: boolean;
}

const codePlugin = createCodePlugin({ themes: ['dracula', 'dracula'] });

// Streamdown uses its default remark plugins (GFM tables, strikethrough, task lists, ...) only
// when `remarkPlugins` is omitted, so append ours to those defaults instead of replacing them.
const DEFAULT_REMARK_PLUGINS = Object.values(defaultRemarkPlugins);
const TUTOR_HINT_REMARK_PLUGINS = [...DEFAULT_REMARK_PLUGINS, remarkTutorHints];
// Let the <tutor-hint> elements our remark plugin creates through sanitization. Raw
// <tutor-hint> HTML in model output has no definition and renders as plain text.
const ALLOWED_TAGS = { [TUTOR_HINT_TAG]: ['dataDefinition', 'data*'] };
// Streamdown's Components type only lists intrinsic elements, so register the custom tag through a cast.
const COMPONENTS = { [TUTOR_HINT_TAG]: TutorHint } as unknown as Components;

const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({
    children,
    tutorHints = false,
    streaming = false,
}) => {
    const content = useMemo(
        () =>
            tutorHints ? prepareTutorHintMarkdown(children ?? '', { streaming }) : (children ?? ''),
        [children, tutorHints, streaming]
    );
    return (
        <Streamdown
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
            plugins={{ code: codePlugin as any, math }}
            remarkPlugins={tutorHints ? TUTOR_HINT_REMARK_PLUGINS : DEFAULT_REMARK_PLUGINS}
            allowedTags={ALLOWED_TAGS}
            components={COMPONENTS}
        >
            {content}
        </Streamdown>
    );
};

export default MarkdownRenderer;
