import type { McpUiResource } from '@learncard/mcp';

import { buildRecognitionCardHtml } from './card-shell';

export const recognitionTemplatePreviewCard: McpUiResource = {
    uri: 'ui://learncard-recognition/template-preview.html',
    name: 'Badge template preview',
    html: buildRecognitionCardHtml(
        'Badge template preview',
        String.raw`
const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
};
const render = (result) => {
    if (!result?.valid || !result.preview) {
        const heading = element('h1', 'This badge needs a few edits');
        const problems = element('ul');
        for (const issue of result?.errors ?? []) {
            if (typeof issue.message === 'string') problems.append(element('li', issue.message));
        }
        cardRoot.replaceChildren(heading, problems);
        return;
    }
    const badge = result.preview;
    const top = element('div', '', 'badge-top');
    const details = element('div');
    const level = typeof badge.name === 'string' ? /^L[0-9]+\b/i.exec(badge.name)?.[0] : null;
    const mark = element('div', level || '★', 'badge-mark');
    mark.setAttribute('aria-hidden', 'true');
    details.append(element('p', 'Badge preview', 'eyebrow'), element('h1', badge.name));
    top.append(mark, details);
    const criteria = element('p', badge.criteria?.narrative);
    cardRoot.replaceChildren(top, element('h2', 'What this recognizes'), element('p', badge.description));
    if (criteria.textContent) {
        cardRoot.append(element('h2', 'How to earn it'), criteria);
    }
};`
    ),
};
