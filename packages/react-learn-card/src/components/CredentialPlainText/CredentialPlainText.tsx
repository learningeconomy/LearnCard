import React from 'react';

import {
    hasCredentialPlainTextFormatting,
    parseCredentialPlainText,
    type CredentialPlainTextNode,
} from '../../helpers/credentialPlainText';

type CredentialPlainTextProps = {
    /** Raw credential field text. Non-strings render unchanged. */
    text?: string | null;
    className?: string;
    /** Trailing controls, such as the truncation "More" button. */
    children?: React.ReactNode;
};

const renderNodes = (
    nodes: CredentialPlainTextNode[],
    suffix: React.ReactNode
): React.ReactNode[] => {
    const elements: React.ReactNode[] = [];
    let index = 0;

    while (index < nodes.length) {
        const node = nodes[index];

        if (!node) break;

        if (node.type === 'blank') {
            const isLast = index === nodes.length - 1;
            elements.push(
                <div key={index} data-testid="credential-text-blank" aria-hidden="true">
                    {'\u00a0'}
                </div>
            );
            if (isLast && suffix) {
                elements.push(<React.Fragment key="suffix">{suffix}</React.Fragment>);
            }
            index += 1;
            continue;
        }

        if (node.type === 'bullet') {
            const start = index;
            const items: Array<{ text: string; key: number }> = [];

            while (index < nodes.length && nodes[index]?.type === 'bullet') {
                const bullet = nodes[index];
                if (bullet?.type === 'bullet') {
                    items.push({ text: bullet.text, key: index });
                }
                index += 1;
            }

            const listIsLast = index === nodes.length;
            elements.push(
                <ul key={start} className="m-0 list-none p-0 pl-4">
                    {items.map((item, itemIndex) => {
                        const itemIsLast = listIsLast && itemIndex === items.length - 1;
                        return (
                            <li
                                key={item.key}
                                data-testid="credential-text-bullet"
                                className="flex items-start"
                            >
                                <span aria-hidden="true" className="w-4 shrink-0">
                                    •
                                </span>
                                <span className="min-w-0 flex-1">
                                    {item.text}
                                    {itemIsLast ? suffix : null}
                                </span>
                            </li>
                        );
                    })}
                </ul>
            );
            continue;
        }

        const isLast = index === nodes.length - 1;
        elements.push(
            <div key={index} data-testid="credential-text-line">
                {node.text}
                {isLast ? suffix : null}
            </div>
        );
        index += 1;
    }

    return elements;
};

/**
 * Renders credential About / Criteria text.
 *
 * A single unformatted line stays a `<p>` containing that string, matching the
 * previous plain-text output. Newlines and `- ` / `* ` bullets become React
 * elements. The string is never parsed as HTML.
 */
export const CredentialPlainText: React.FC<CredentialPlainTextProps> = ({
    text,
    className = '',
    children,
}) => {
    if (typeof text !== 'string' || !hasCredentialPlainTextFormatting(text)) {
        return (
            <p className={className}>
                {text}
                {children}
            </p>
        );
    }

    return (
        <div className={`w-full min-w-0 ${className}`}>
            {renderNodes(parseCredentialPlainText(text), children)}
        </div>
    );
};

export default CredentialPlainText;
