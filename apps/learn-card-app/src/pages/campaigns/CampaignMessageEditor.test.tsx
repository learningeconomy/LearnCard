import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inAppMessageValidator } from '@learncard/types';
import { CampaignMessageEditor } from './CampaignMessageEditor';
import { removeMessageItem } from './message-editor/schemaFields';

const base = {
    title: 'Welcome',
    body: 'Hello',
    presentation: 'modal',
    frequency: 'once',
    actions: [],
};
afterEach(cleanup);
const mount = (message: unknown = base) => {
    const changed = vi.fn();
    const Harness = () => {
        const [value, setValue] = useState(JSON.stringify(message, null, 2));
        return (
            <CampaignMessageEditor
                value={value}
                campaignId="test-campaign"
                onChange={next => {
                    changed(next);
                    setValue(next);
                }}
            />
        );
    };
    render(<Harness />);
    return changed;
};
const jsonTab = () => fireEvent.click(screen.getByRole('tab', { name: 'JSON' }));
const fieldsTab = () => fireEvent.click(screen.getByRole('tab', { name: 'Fields' }));
const currentJson = () =>
    JSON.parse((screen.getByLabelText('Message JSON') as HTMLTextAreaElement).value);
const change = (label: string, value: string) =>
    fireEvent.change(screen.getAllByLabelText(label, { exact: true })[0], { target: { value } });

describe('CampaignMessageEditor', () => {
    it('defaults to Fields and does not dirty or normalize the message on mode changes', () => {
        const changed = mount({ ...base, futureSetting: { keep: true } });
        expect(screen.getByLabelText('Title', { exact: true })).toHaveValue('Welcome');
        jsonTab();
        expect(currentJson()).toEqual({ ...base, futureSetting: { keep: true } });
        fieldsTab();
        expect(changed).not.toHaveBeenCalled();
    });

    it('synchronizes both directions and preserves unexposed root and nested properties', () => {
        const original = {
            ...base,
            enabled: false,
            media: {
                type: 'image',
                url: 'https://example.com/a.png',
                aspect: '1:1',
                alt: 'Art',
                future: { focalPoint: 4 },
            },
            futureSetting: { keep: true },
            actions: [
                {
                    label: 'Go',
                    action: { type: 'externalLink', url: 'https://example.com', future: 'keep' },
                    custom: true,
                },
            ],
            locales: { es: { title: 'Hola', custom: 'keep' } },
        };
        mount(original);
        change('Title', 'Updated');
        change('Alternative text', 'Updated art');
        jsonTab();
        expect(currentJson()).toEqual({
            ...original,
            title: 'Updated',
            media: { ...original.media, alt: 'Updated art' },
        });
        change('Message JSON', JSON.stringify({ ...original, title: 'From JSON', priority: 17 }));
        fieldsTab();
        expect(screen.getAllByLabelText('Title', { exact: true })[0]).toHaveValue('From JSON');
        expect(screen.getByLabelText('Priority')).toHaveValue(17);
        expect(screen.getByLabelText('Message enabled')).not.toBeChecked();
    });

    it.each(['{', 'null', '[]', '"text"'])(
        'retains invalid raw input %s when switching to Fields',
        raw => {
            mount();
            jsonTab();
            change('Message JSON', raw);
            fieldsTab();
            expect(screen.getByText(/Your JSON has been kept exactly/)).toBeInTheDocument();
            fireEvent.click(screen.getByRole('button', { name: 'Edit JSON' }));
            expect(screen.getByLabelText('Message JSON')).toHaveValue(raw);
        }
    );

    it('offers every format and frequency, validates numeric fields, and can repair invalid objects', () => {
        mount({ ...base, title: 12 });
        expect(within(screen.getByLabelText('Format')).getAllByRole('option')).toHaveLength(6);
        expect(within(screen.getByLabelText('Frequency')).getAllByRole('option')).toHaveLength(4);
        change('Title', 'Fixed title');
        change('Frequency', '3');
        change('Days between messages', '0');
        expect(screen.getByText(/everyDays:/)).toBeInTheDocument();
        change('Days between messages', '3');
        expect(screen.getByText('Valid message')).toBeInTheDocument();
        jsonTab();
        expect(currentJson().frequency).toEqual({ everyDays: 3 });
    });

    it('constructs supported button targets, media and default flags using native controls', () => {
        mount();
        fireEvent.click(screen.getByLabelText('Media', { exact: true }));
        change('Type', 'image');
        change('URL', 'https://example.com/image.png');
        fireEvent.click(screen.getByRole('button', { name: 'Add button' }));
        expect(within(screen.getByLabelText('Button action')).getAllByRole('option')).toHaveLength(
            7
        );
        change('Button label', 'Open app');
        change('Button action', '5');
        change('App listing ID', 'example-listing');
        fireEvent.click(screen.getByLabelText('Message enabled'));
        jsonTab();
        const message = currentJson();
        expect(message.media).toEqual({
            type: 'image',
            url: 'https://example.com/image.png',
            aspect: '16:9',
        });
        expect(message.actions[0]).toEqual({
            label: 'Open app',
            style: 'secondary',
            closeOnComplete: true,
            action: { type: 'openApp', listingId: 'example-listing' },
        });
        expect(message.enabled).toBe(false);
        expect(inAppMessageValidator.safeParse({ ...message, id: 'test-campaign' }).success).toBe(
            true
        );
    });

    it('creates story and iframe configuration and confirms destructive format changes', () => {
        mount();
        change('Format', 'story');
        expect(screen.getByRole('button', { name: 'Add screen' })).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Add screen' }));
        change('Format', 'iframe');
        fireEvent.click(screen.getByRole('button', { name: 'Keep current format' }));
        expect(screen.getByLabelText('Format')).toHaveValue('story');
        change('Format', 'iframe');
        fireEvent.click(screen.getByRole('button', { name: 'Change format' }));
        change('URL', 'https://example.com/embed');
        expect(screen.getByText('Valid message')).toBeInTheDocument();
        jsonTab();
        expect(currentJson().steps).toBeUndefined();
        expect(currentJson().iframe).toEqual({ url: 'https://example.com/embed' });
    });

    it('confirms incompatible settings and initializes and clears tour fields', () => {
        mount({
            ...base,
            dismissible: false,
            actions: [{ label: 'Close', action: { type: 'dismiss' } }],
            locales: { es: { title: 'Hola', actionLabels: ['Cerrar'] } },
        });
        change('Format', 'tour');
        fireEvent.click(screen.getByRole('button', { name: 'Keep current format' }));
        expect(screen.getByLabelText('Format')).toHaveValue('modal');
        change('Format', 'tour');
        fireEvent.click(screen.getByRole('button', { name: 'Change format' }));
        change('What do you want to highlight?', 'nav.apps');
        expect(screen.getByText('Valid message')).toBeInTheDocument();
        jsonTab();
        expect(currentJson().tour.steps).toEqual([
            { anchor: 'nav.apps', route: '/launchpad', title: 'Welcome' },
        ]);
        expect(currentJson().locales.es).toEqual({ title: 'Hola' });
        change(
            'Message JSON',
            JSON.stringify({
                ...currentJson(),
                locales: { es: { title: 'Hola', steps: [{ title: 'Aplicaciones' }] } },
            })
        );
        fieldsTab();
        change('Format', 'banner');
        fireEvent.click(screen.getByRole('button', { name: 'Keep current format' }));
        expect(screen.getByLabelText('What do you want to highlight?')).toHaveValue('nav.apps');
        change('Format', 'banner');
        fireEvent.click(screen.getByRole('button', { name: 'Change format' }));
        jsonTab();
        expect(currentJson().tour).toBeUndefined();
        expect(currentJson().locales.es).toEqual({ title: 'Hola' });
    });

    it('groups known controls and updates the suggested page as the target changes', () => {
        mount();
        change('Format', 'tour');
        const picker = screen.getByRole('combobox', { name: 'What do you want to highlight?' });
        const wallet = within(picker).getByRole('group', { name: 'Wallet' });
        const nav = within(picker).getByRole('group', { name: 'Navigation' });
        const history = within(picker).getByRole('group', { name: 'Learning History' });
        expect(
            within(wallet).getByRole('option', { name: 'Achievements card' })
        ).toBeInTheDocument();
        expect(within(nav).getByRole('option', { name: 'Apps navigation' })).toBeInTheDocument();
        expect(
            within(history).getByRole('option', { name: 'Transcript card' })
        ).toBeInTheDocument();

        change('What do you want to highlight?', 'wallet.category.achievement');
        const pagePicker = screen.getByRole('combobox', { name: 'Where should this step happen?' });
        expect(pagePicker).toHaveDisplayValue('Wallet page');
        expect(screen.queryByLabelText('Destination path')).not.toBeInTheDocument();
        change('What do you want to highlight?', 'learning-history.detail');
        expect(pagePicker).toHaveDisplayValue('Learning History page');
        jsonTab();
        expect(currentJson().tour.steps).toEqual([
            { anchor: 'learning-history.detail', route: '/learninghistory', title: 'Welcome' },
        ]);
    });

    it('keeps the current-page choice when changing controls and can restore the suggested page', () => {
        mount();
        change('Format', 'tour');
        change('What do you want to highlight?', 'wallet.category.achievement');
        change('Where should this step happen?', 'stay');
        change('What do you want to highlight?', 'nav.apps');
        expect(
            screen.getByRole('combobox', { name: 'Where should this step happen?' })
        ).toHaveDisplayValue('Stay on the current page');
        jsonTab();
        expect(currentJson().tour.steps[0]).toEqual({ anchor: 'nav.apps', title: 'Welcome' });

        fieldsTab();
        change('Where should this step happen?', 'suggested');
        jsonTab();
        expect(currentJson().tour.steps[0].route).toBe('/launchpad');
    });

    it('keeps custom JSON targets and explicit destinations until edited', () => {
        const step = { anchor: 'custom.control', route: '/my-custom-page', title: 'Custom' };
        const changed = mount({ ...base, presentation: 'tour', tour: { steps: [step] } });
        const picker = screen.getByRole('combobox', { name: 'What do you want to highlight?' });
        expect(picker).toHaveValue('custom.control');
        expect(
            screen.getByRole('combobox', { name: 'Where should this step happen?' })
        ).toHaveDisplayValue('Custom page (set in JSON)');
        expect(
            within(picker).getByRole('option', { name: 'Custom target (set in JSON)' })
        ).toHaveProperty('selected', true);
        jsonTab();
        expect(currentJson().tour.steps[0]).toEqual(step);
        fieldsTab();
        expect(changed).not.toHaveBeenCalled();

        change('What do you want to highlight?', 'nav.apps');
        jsonTab();
        expect(currentJson().tour.steps[0]).toEqual({ ...step, anchor: 'nav.apps' });
    });

    it('can repair a previously authored tour with unsupported settings in Fields', () => {
        mount({
            ...base,
            presentation: 'tour',
            dismissible: false,
            actions: [{ label: 'Close', action: { type: 'dismiss' } }],
            tour: { steps: [{ anchor: 'nav.apps', title: 'Apps' }] },
        });
        expect(screen.getByText('Needs attention')).toBeInTheDocument();
        fireEvent.click(screen.getByRole('button', { name: 'Remove buttons 1' }));
        fireEvent.click(screen.getByLabelText('Allow dismissal'));
        expect(screen.getByText('Valid message')).toBeInTheDocument();
    });

    it('keeps localized tour titles, bodies and button labels with their targets on removal', () => {
        const last = { title: 'Tres', body: 'Final', actionLabels: ['Listo'] };
        mount({
            ...base,
            presentation: 'tour',
            tour: { steps: ['one', 'two', 'three'].map(anchor => ({ anchor, title: anchor })) },
            locales: {
                es: { title: 'Hola', steps: [null, { title: 'Dos' }, last] },
                fr: { steps: [null] },
            },
        });
        fireEvent.click(screen.getByRole('button', { name: 'Remove tour steps 2' }));
        jsonTab();
        expect(currentJson().tour.steps.map((step: { anchor: string }) => step.anchor)).toEqual([
            'one',
            'three',
        ]);
        expect(currentJson().locales).toEqual({
            es: { title: 'Hola', steps: [null, last] },
            fr: { steps: [null] },
        });
    });

    it('edits nested targeting without flattening it and supports triggers and translations', () => {
        const targeting = { all: [{ platform: ['web'] }, { not: { role: ['admin'] } }] };
        mount({ ...base, targeting });
        change('Roles 1', 'learner');
        fireEvent.click(screen.getByLabelText('Event trigger', { exact: true }));
        change('Event', 'app.opened');
        fireEvent.click(screen.getByLabelText('Translations', { exact: true }));
        change('Language tag', 'es');
        fireEvent.click(screen.getByRole('button', { name: 'Add language' }));
        const titles = screen.getAllByLabelText('Title', { exact: true });
        fireEvent.change(titles[titles.length - 1], { target: { value: 'Hola' } });
        jsonTab();
        expect(currentJson().targeting).toEqual({
            all: [{ platform: ['web'] }, { not: { role: ['learner'] } }],
        });
        expect(currentJson().trigger).toEqual({ event: 'app.opened', windowMinutes: 10 });
        expect(currentJson().locales).toEqual({ es: { title: 'Hola' } });
    });

    it('keeps screen and button translations aligned on removal', () => {
        const message = {
            ...base,
            steps: [{ title: 'One' }, { title: 'Two', actions: [{ label: 'A' }, { label: 'B' }] }],
            actions: [{ label: 'A' }, { label: 'B' }],
            locales: {
                es: {
                    steps: [{ title: 'Uno' }, { title: 'Dos', actionLabels: ['AA', 'BB'] }],
                    actionLabels: [null, 'BB'],
                    custom: true,
                },
            },
        };
        const withoutScreen = removeMessageItem(message, ['steps'], 0);
        expect(withoutScreen.locales).toEqual({
            es: { ...message.locales.es, steps: [message.locales.es.steps[1]] },
        });
        const withoutAction = removeMessageItem(message, ['actions'], 0);
        expect(withoutAction.locales).toEqual({
            es: { ...message.locales.es, actionLabels: ['BB'] },
        });
        const withoutStepAction = removeMessageItem(message, ['steps', 1, 'actions'], 0);
        expect(withoutStepAction.locales).toEqual({
            es: {
                ...message.locales.es,
                steps: [{ title: 'Uno' }, { title: 'Dos', actionLabels: ['BB'] }],
            },
        });
        expect(message.locales.es.actionLabels).toEqual([null, 'BB']);
    });
});
