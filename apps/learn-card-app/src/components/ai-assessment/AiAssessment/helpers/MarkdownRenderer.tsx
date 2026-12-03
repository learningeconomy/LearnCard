import React, { useMemo } from 'react';
import { Streamdown, type Components } from 'streamdown';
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
}

const codePlugin = createCodePlugin({ themes: ['dracula', 'dracula'] });

const REMARK_PLUGINS = [remarkTutorHints];
// Let the <tutor-hint> elements our remark plugin creates through sanitization. Raw
// <tutor-hint> HTML in model output has no definition and renders as plain text.
const ALLOWED_TAGS = { [TUTOR_HINT_TAG]: ['dataDefinition', 'data*'] };
// Streamdown's Components type only lists intrinsic elements, so register the custom tag through a cast.
const COMPONENTS = { [TUTOR_HINT_TAG]: TutorHint } as unknown as Components;

const MarkdownRenderer: React.FC<MarkdownRendererProps> = ({ children }) => {
    const content = useMemo(() => prepareTutorHintMarkdown(children ?? ''), [children]);
    return (
        <Streamdown
            // eslint-disable-next-line @typescript-eslint/no-explicit-any -- existing loose type; tightening it is a typing change, out of scope for this lint-only PR
            plugins={{ code: codePlugin as any, math }}
            remarkPlugins={REMARK_PLUGINS}
            allowedTags={ALLOWED_TAGS}
            components={COMPONENTS}
        >
            {content}
        </Streamdown>
    );
};

export default MarkdownRenderer;
