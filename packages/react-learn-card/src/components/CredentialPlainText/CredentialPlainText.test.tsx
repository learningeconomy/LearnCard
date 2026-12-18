// @vitest-environment jsdom

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import TruncateTextBox from '../VCDisplayCard2/TruncateTextBox';
import CredentialPlainText from './CredentialPlainText';

const HTML_TEXT = '<img src=x onerror="alert(1)"><b>bold</b> <script>alert(1)</script>';

describe('CredentialPlainText', () => {
    it('renders newlines and a visible blank line between paragraphs', () => {
        render(<CredentialPlainText text={'First line\nSecond line\n\nNew paragraph'} />);

        const lines = screen.getAllByTestId('credential-text-line').map(node => node.textContent);
        expect(lines).toEqual(['First line', 'Second line', 'New paragraph']);
        expect(screen.getAllByTestId('credential-text-blank')).toHaveLength(1);
        expect(screen.queryByRole('list')).toBeNull();
    });

    it('renders "- " lines as indented bullets whose text wraps beside the marker', () => {
        render(<CredentialPlainText text={'Lessons completed:\n- Knife skills\n- Food safety'} />);

        expect(screen.getByTestId('credential-text-line').textContent).toBe('Lessons completed:');
        const items = screen.getAllByRole('listitem');
        expect(items.map(item => item.textContent)).toEqual(['•Knife skills', '•Food safety']);

        for (const item of items) {
            expect(item.className).toContain('flex');
            const marker = item.querySelector('[aria-hidden="true"]');
            const body = item.querySelector('.min-w-0');
            expect(marker?.className).toContain('shrink-0');
            expect(body?.className).toContain('flex-1');
            expect(body?.textContent).not.toContain('•');
        }
    });

    it('renders "* " lines as the same bullet list', () => {
        render(<CredentialPlainText text={'Lessons completed:\n* Knife skills\n* Food safety'} />);

        expect(screen.getAllByRole('listitem').map(item => item.textContent)).toEqual([
            '•Knife skills',
            '•Food safety',
        ]);
    });

    it('renders a single line as an unchanged paragraph', () => {
        const text = 'Completed the kitchen practicum.';
        const { container } = render(<CredentialPlainText text={text} />);

        const paragraph = container.querySelector('p');
        expect(paragraph).not.toBeNull();
        expect(paragraph?.textContent).toBe(text);
        expect(paragraph?.childNodes).toHaveLength(1);
        expect(paragraph?.childNodes[0]?.nodeType).toBe(Node.TEXT_NODE);
        expect(container.querySelector('div, ul, li, br')).toBeNull();
    });

    it('renders HTML-looking text as literal text', () => {
        const { container } = render(<CredentialPlainText text={HTML_TEXT} />);

        expect(container.textContent).toBe(HTML_TEXT);
        expect(container.querySelector('img, b, script')).toBeNull();
        expect(container.innerHTML).toContain('&lt;b&gt;bold&lt;/b&gt;');
        expect(container.innerHTML).not.toContain('<b>');
    });
});

describe('TruncateTextBox credential text', () => {
    it('keeps truncation on formatted text and reveals the rest from More', () => {
        const text = 'First line\nSecond line\n\nNew paragraph that continues past the preview.';
        render(<TruncateTextBox text={text} truncateThreshold={'First line\nSecond'.length} />);

        const previewLines = screen.getAllByTestId('credential-text-line');
        expect(previewLines.map(node => node.textContent?.replace(/\.\.\..*$/, ''))).toEqual([
            'First line',
            'Second',
        ]);
        expect(screen.queryByText(/New paragraph/)).toBeNull();
        expect(screen.getByRole('button', { name: 'More' })).toBeTruthy();

        fireEvent.click(screen.getByRole('button', { name: 'More' }));

        const expandedLines = screen.getAllByTestId('credential-text-line');
        expect(expandedLines[0]?.textContent).toBe('First line');
        expect(expandedLines[1]?.textContent).toBe('Second line');
        expect(expandedLines[2]?.textContent).toContain(
            'New paragraph that continues past the preview.'
        );
        expect(screen.getAllByTestId('credential-text-blank')).toHaveLength(1);
        expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
    });

    it('truncates a single line the same way as before', () => {
        const text = 'Completed the kitchen practicum with a passing practical exam.';
        const { container } = render(<TruncateTextBox text={text} truncateThreshold={20} />);

        const paragraph = container.querySelector('p');
        expect(paragraph?.textContent?.startsWith(text.slice(0, 20))).toBe(true);
        expect(paragraph?.textContent).toContain('...');
        expect(paragraph?.textContent).not.toContain(text);
        expect(container.querySelector('[data-testid="credential-text-line"]')).toBeNull();

        fireEvent.click(screen.getByRole('button', { name: 'More' }));
        expect(container.querySelector('p')?.textContent).toContain(text);
    });

    it('escapes HTML in both the preview and the expanded text', () => {
        const { container } = render(
            <TruncateTextBox text={`${HTML_TEXT}\n- still text`} truncateThreshold={12} />
        );

        expect(container.querySelector('img, b, script')).toBeNull();
        expect(container.innerHTML).toContain('&lt;');

        fireEvent.click(screen.getByRole('button', { name: 'More' }));

        expect(container.textContent).toContain(HTML_TEXT);
        expect(container.textContent).toContain('still text');
        expect(container.querySelector('img, b, script')).toBeNull();
    });
});
