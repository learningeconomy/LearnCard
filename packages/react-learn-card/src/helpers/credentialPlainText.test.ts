import { describe, expect, it } from 'vitest';

import { hasCredentialPlainTextFormatting, parseCredentialPlainText } from './credentialPlainText';

describe('parseCredentialPlainText', () => {
    it('keeps single newlines as lines and a blank line between paragraphs', () => {
        expect(parseCredentialPlainText('First line\nSecond line\n\nNew paragraph')).toEqual([
            { type: 'text', text: 'First line' },
            { type: 'text', text: 'Second line' },
            { type: 'blank' },
            { type: 'text', text: 'New paragraph' },
        ]);
    });

    it('turns lines that start with "- " into bullet items', () => {
        expect(
            parseCredentialPlainText('Lessons completed:\n- Knife skills\n- Food safety')
        ).toEqual([
            { type: 'text', text: 'Lessons completed:' },
            { type: 'bullet', text: 'Knife skills' },
            { type: 'bullet', text: 'Food safety' },
        ]);
    });

    it('turns lines that start with "* " into bullet items', () => {
        expect(
            parseCredentialPlainText('Lessons completed:\n* Knife skills\n* Food safety')
        ).toEqual([
            { type: 'text', text: 'Lessons completed:' },
            { type: 'bullet', text: 'Knife skills' },
            { type: 'bullet', text: 'Food safety' },
        ]);
    });

    it('leaves a single line unchanged', () => {
        expect(parseCredentialPlainText('Completed the kitchen practicum.')).toEqual([
            { type: 'text', text: 'Completed the kitchen practicum.' },
        ]);
        expect(hasCredentialPlainTextFormatting('Completed the kitchen practicum.')).toBe(false);
    });

    it('does not treat HTML or other Markdown as formatting', () => {
        const html = '<img src=x onerror="alert(1)"><b>bold</b>';
        expect(parseCredentialPlainText(html)).toEqual([{ type: 'text', text: html }]);
        expect(parseCredentialPlainText('**bold** and # heading and 1. ordered')).toEqual([
            { type: 'text', text: '**bold** and # heading and 1. ordered' },
        ]);
        expect(parseCredentialPlainText('Score - 10 and *emphasis* inline')).toEqual([
            { type: 'text', text: 'Score - 10 and *emphasis* inline' },
        ]);
    });

    it('requires a space after the list marker', () => {
        expect(parseCredentialPlainText('-Knife skills\n*Food safety')).toEqual([
            { type: 'text', text: '-Knife skills' },
            { type: 'text', text: '*Food safety' },
        ]);
    });
});
