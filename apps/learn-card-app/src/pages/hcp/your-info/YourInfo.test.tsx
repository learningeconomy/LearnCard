import React from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HcpEntry, HcpGrant } from 'learn-card-base/hcp/useHcp';

import YourInfoCard from './YourInfoCard';
import YourInfoPage from './YourInfoPage';
import { testEntry, testGrant, withCategories } from './testFixtures';

const state = vi.hoisted(() => ({
    entries: [] as HcpEntry[],
    grants: [] as HcpGrant[],
    truncated: false,
    loadFailed: false,
    pending: false,
    mutate: vi.fn(),
    refetch: vi.fn(),
    toast: vi.fn(),
    auth: { tag: 'ready', profile: { tag: 'present' } } as unknown,
}));

vi.mock('learn-card-base', async () => {
    const real = await vi.importActual<typeof import('learn-card-base/auth-status/authStatus')>(
        'learn-card-base/auth-status/authStatus'
    );
    return {
        shouldPromptProfileOnboarding: real.shouldPromptProfileOnboarding,
        useAuthStatus: () => state.auth,
        useGetProfile: () => ({ refetch: vi.fn() }),
        useToast: () => ({ presentToast: state.toast }),
        ToastTypeEnum: { Success: 'success', Error: 'error' },
    };
});

vi.mock('../../../components/network-prompts/hooks/useJoinLCNetworkModal', () => ({
    default: () => ({ handlePresentJoinNetworkModal: vi.fn() }),
}));

vi.mock('learn-card-base/hcp/useHcp', () => ({
    useHcpChange: () => ({ mutate: state.mutate, isPending: false, isError: false }),
    useHcpEntries: () =>
        state.pending
            ? { isPending: true, isError: false }
            : state.loadFailed
              ? { isPending: false, isError: true, refetch: state.refetch }
              : {
                    isPending: false,
                    isError: false,
                    data: { entries: state.entries, truncated: state.truncated },
                    refetch: state.refetch,
                },
    useHcpGrants: () => ({ isPending: false, isError: false, data: state.grants }),
}));

const renderPage = (path = '/privacy-and-data/my-info') =>
    render(
        <MemoryRouter initialEntries={[path]}>
            <YourInfoPage />
        </MemoryRouter>
    );

const renderCard = () =>
    render(
        <MemoryRouter>
            <YourInfoCard />
        </MemoryRouter>
    );

const areaButton = (name: RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
    state.entries = [];
    state.grants = [];
    state.truncated = false;
    state.loadFailed = false;
    state.pending = false;
    state.mutate.mockReset();
    state.refetch.mockReset();
    state.toast.mockReset();
    state.auth = { tag: 'ready', profile: { tag: 'present' } };
});

afterEach(cleanup);

describe('Your info page', () => {
    it('shows the meter, the eight areas and opens How I like to talk first', () => {
        state.entries = [
            testEntry('1', 'general_preferences', 'I like egg nog'),
            testEntry('2', 'general_preferences', 'I like spicy food'),
            testEntry('3', 'goals_and_constraints', 'Finish my CS certificate by June'),
        ];
        state.grants = [testGrant('Claude Code', ['general_preferences'])];
        renderPage();

        expect(screen.getByText('1/8 areas filled')).toBeTruthy();
        expect(screen.getByRole('meter').getAttribute('aria-valuenow')).toBe('1');
        expect(screen.getAllByRole('heading', { level: 3 })).toHaveLength(8);
        expect(areaButton(/How I like to talk/).getAttribute('aria-expanded')).toBe('true');
        expect(screen.getByText('Seen by Claude Code')).toBeTruthy();
        expect(screen.getByText('I like egg nog')).toBeTruthy();
        expect(screen.queryByText('Finish my CS certificate by June')).toBeNull();
        expect(screen.getByText('Off for every app until you turn it on')).toBeTruthy();
        expect(screen.getAllByText('Private').length).toBeGreaterThan(0);
    });

    it('keeps one area open at a time', () => {
        renderPage();
        fireEvent.click(areaButton(/Goals & limits/));
        expect(areaButton(/Goals & limits/).getAttribute('aria-expanded')).toBe('true');
        expect(areaButton(/How I like to talk/).getAttribute('aria-expanded')).toBe('false');
        fireEvent.click(areaButton(/Goals & limits/));
        expect(areaButton(/Goals & limits/).getAttribute('aria-expanded')).toBe('false');
    });

    it('prefills the add box from a chip and saves only on Add', () => {
        renderPage();
        fireEvent.click(screen.getByRole('button', { name: 'Keep answers short and skimmable' }));
        const input = screen.getByRole('textbox', { name: 'Add to How I like to talk' });
        expect((input as HTMLInputElement).value).toBe('Keep answers short and skimmable');
        expect(state.mutate).not.toHaveBeenCalled();

        fireEvent.click(screen.getByRole('button', { name: 'Add' }));
        expect(state.mutate).toHaveBeenCalledTimes(1);
        const [change] = state.mutate.mock.calls[0] ?? [];
        expect(change).toMatchObject({
            kind: 'add',
            input: {
                content: { value: 'Keep answers short and skimmable' },
                classification: { categories: ['general_preferences'] },
            },
        });
    });

    it('marks a saved chip Added and blocks a duplicate Add', () => {
        state.entries = [testEntry('1', 'goals_and_constraints', 'I have about 20 minutes a day')];
        renderPage();
        fireEvent.click(areaButton(/Goals & limits/));

        const added = screen.getByRole('button', {
            name: 'I have about 20 minutes a day, already added',
        });
        expect(added.getAttribute('aria-disabled')).toBe('true');
        fireEvent.click(added);
        const input = screen.getByRole('textbox', { name: 'Add to Goals & limits' });
        expect((input as HTMLInputElement).value).toBe('');

        fireEvent.change(input, { target: { value: '  i have ABOUT 20 minutes a day ' } });
        expect(screen.getByRole('alert').textContent).toBe('This is already in Goals & limits.');
        expect((screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(
            true
        );
    });

    it('disables Add while the box is empty', () => {
        renderPage();
        expect((screen.getByRole('button', { name: 'Add' }) as HTMLButtonElement).disabled).toBe(
            true
        );
    });

    it('lists suggestions with the app and area, and accepts or dismisses them', () => {
        state.entries = [
            testEntry('1', 'education_learner_profile', 'I study best in the morning'),
            testEntry('s1', 'education_learner_profile', 'I am learning about Computer Vision', {
                status: 'suggested',
                app: 'Claude Code',
            }),
            testEntry('s2', 'education_learner_profile', 'I study best in the morning', {
                status: 'suggested',
                app: 'AI Learning Passport',
            }),
        ];
        renderPage();
        const inbox = screen.getByRole('region', { name: 'Suggestions' });
        expect(within(inbox).getByText('2 new')).toBeTruthy();
        expect(within(inbox).getByText('Claude Code suggested this for How I learn')).toBeTruthy();

        const [accept, acceptDuplicate] = within(inbox).getAllByRole('button', { name: 'Accept' });
        fireEvent.click(accept!);
        expect(state.mutate).toHaveBeenLastCalledWith({
            kind: 'accept',
            entryId: 's1',
            version: 1,
        });
        // Accepting what is already saved drops the suggestion instead of saving it twice.
        fireEvent.click(acceptDuplicate!);
        expect(state.mutate).toHaveBeenLastCalledWith({ kind: 'dismiss', entryId: 's2' });
        // Suggestions never count toward the meter.
        expect(screen.getByText('0/8 areas filled')).toBeTruthy();
    });

    it('shows the empty state with no suggestions block', () => {
        renderPage();
        expect(screen.getByText('0/8 areas filled')).toBeTruthy();
        expect(screen.getByText('Nothing here yet')).toBeTruthy();
        expect(screen.queryByRole('region', { name: 'Suggestions' })).toBeNull();
    });

    it('opens the add form from the hub link', () => {
        renderPage('/privacy-and-data/my-info?add=1');
        expect(screen.getByLabelText('What should apps know?')).toBeTruthy();
        const topic = screen.getByLabelText('Topic') as HTMLSelectElement;
        expect([...topic.options].map(option => option.textContent)).toEqual([
            'How I like to talk',
            'Goals & limits',
            'How I learn',
            'My work',
            'What I care about',
            'My schedule',
            'Where I am',
            'Access & wellbeing',
        ]);
    });

    it('leaves Shopping out and shows custom categories in their own group', () => {
        state.entries = [
            testEntry('1', 'purchase_history_preferences', 'I buy used books'),
            testEntry('2', 'https://example.org/categories/hobbies', 'I knit'),
        ];
        renderPage();
        expect(screen.queryByRole('heading', { name: 'Shopping' })).toBeNull();
        expect(screen.queryByText('I buy used books')).toBeNull();
        expect(screen.getByRole('heading', { name: 'Hobbies' })).toBeTruthy();
        expect(screen.getByText('I knit')).toBeTruthy();
    });

    it('shows the error card and retries', () => {
        state.loadFailed = true;
        renderPage();
        expect(screen.getByText('Something went wrong')).toBeTruthy();
        fireEvent.click(screen.getByRole('button', { name: 'Try Again' }));
        expect(state.refetch).toHaveBeenCalledTimes(1);
    });

    it('shows the truncation footer only when the list is cut', () => {
        state.truncated = true;
        renderPage();
        expect(screen.getByText('Showing your first 500 items.')).toBeTruthy();
    });
});

describe('Your info hub card', () => {
    it('summarizes saved info, topics and waiting suggestions', () => {
        state.entries = [
            testEntry('1', 'general_preferences', 'A'),
            testEntry('2', 'general_preferences', 'B'),
            testEntry('3', 'education_learner_profile', 'C'),
            testEntry('s', 'education_learner_profile', 'D', { status: 'suggested', app: 'X' }),
        ];
        renderCard();
        expect(screen.getByText('1/8 areas filled')).toBeTruthy();
        expect(screen.getByText('3 things saved across 2 areas')).toBeTruthy();
        expect(screen.getByText('How I like to talk · How I learn')).toBeTruthy();
        expect(screen.getByText('1 suggestion waiting for you')).toBeTruthy();
        expect(screen.getByRole('link', { name: 'Review my info' }).getAttribute('href')).toBe(
            '/privacy-and-data/my-info'
        );
    });

    it('offers Add info when nothing is saved', () => {
        renderCard();
        expect(screen.getByText('0/8 areas filled')).toBeTruthy();
        expect(screen.getByRole('link', { name: 'Add info' }).getAttribute('href')).toBe(
            '/privacy-and-data/my-info?add=1'
        );
        expect(screen.queryByText(/things saved/)).toBeNull();
    });

    it('shows the empty card without loading HCP data when there is no profile', () => {
        state.auth = { tag: 'ready', profile: { tag: 'absent' } };
        state.loadFailed = true;
        renderCard();
        expect(screen.getByRole('link', { name: 'Add info' })).toBeTruthy();
        expect(screen.queryByText('Something went wrong')).toBeNull();
    });
});

// Review 6344483058 regressions.
describe('review 6344483058', () => {
    it('names an app that reads a multi-category entry through its second category', () => {
        state.entries = [
            withCategories(testEntry('1', 'health_context', 'Uses a screen reader'), [
                'health_context',
                'general_preferences',
            ]),
        ];
        state.grants = [testGrant('Claude Code', ['general_preferences'])];
        renderPage();
        const access = areaButton(/Access & wellbeing/).closest('h3')!.parentElement!;
        expect(within(access).queryByText('Off for every app until you turn it on')).toBeNull();
        expect(within(access).getByText('Seen by Claude Code')).toBeTruthy();
    });

    it('does not list an app whose grant only writes the area', () => {
        state.grants = [testGrant('Writer', ['general_preferences'], ['write'])];
        renderPage();
        expect(screen.queryByText('Seen by Writer')).toBeNull();
        expect(screen.getAllByText('Not shared').length).toBeGreaterThan(0);
    });

    it('accepts a suggestion that only matches an expired entry', () => {
        state.entries = [
            testEntry('old', 'education_learner_profile', 'I study best in the morning', {
                status: 'expired',
            }),
            testEntry('s1', 'education_learner_profile', 'I study best in the morning', {
                status: 'suggested',
                app: 'Claude Code',
            }),
        ];
        renderPage();
        const inbox = screen.getByRole('region', { name: 'Suggestions' });
        fireEvent.click(within(inbox).getByRole('button', { name: 'Accept' }));
        expect(state.mutate).toHaveBeenLastCalledWith({
            kind: 'accept',
            entryId: 's1',
            version: 1,
        });
    });
});

// Review 6359258389 regressions: Accept must not withdraw a suggestion unless an
// equivalent, usable entry already exists.
describe('review 6359258389', () => {
    const suggestion = () =>
        testEntry('s1', 'general_preferences', 'I like egg nog', {
            status: 'suggested',
            app: 'Claude Code',
        });
    const acceptFromInbox = () => {
        renderPage();
        const inbox = screen.getByRole('region', { name: 'Suggestions' });
        fireEvent.click(within(inbox).getByRole('button', { name: 'Accept' }));
        return state.mutate.mock.lastCall?.[0];
    };

    it('accepts a suggestion whose match is past validUntil but still marked active', () => {
        const lapsed = testEntry('old', 'general_preferences', 'i like  egg nog');
        state.entries = [
            {
                ...lapsed,
                assertion: { ...lapsed.assertion, validUntil: '2020-01-01T00:00:00.000Z' },
            },
            suggestion(),
        ];
        expect(acceptFromInbox()).toEqual({ kind: 'accept', entryId: 's1', version: 1 });
    });

    it('accepts a suggestion whose match has different categories', () => {
        state.entries = [
            testEntry('old', 'general_preferences', 'I like egg nog'),
            {
                ...suggestion(),
                classification: {
                    categories: ['general_preferences', 'health_context'],
                    dimension: null,
                },
            },
        ];
        expect(acceptFromInbox()).toEqual({ kind: 'accept', entryId: 's1', version: 1 });
    });

    it('accepts a suggestion whose match has different permitted purposes', () => {
        state.entries = [
            {
                ...testEntry('old', 'general_preferences', 'I like egg nog'),
                classification: {
                    categories: ['general_preferences'],
                    dimension: null,
                    permittedPurposes: ['learning'],
                },
            },
            suggestion(),
        ];
        expect(acceptFromInbox()).toEqual({ kind: 'accept', entryId: 's1', version: 1 });
    });

    it('still withdraws a suggestion that matches an equivalent active entry', () => {
        state.entries = [testEntry('old', 'general_preferences', 'I like egg nog'), suggestion()];
        expect(acceptFromInbox()).toEqual({ kind: 'dismiss', entryId: 's1' });
    });
});

// Review 6361180039: a saved entry is a duplicate only if it lasts at least as long
// as the suggestion.
describe('review 6361180039', () => {
    const withUntil = (entry: HcpEntry, validUntil: string | null): HcpEntry => ({
        ...entry,
        assertion: { ...entry.assertion, validUntil },
    });
    const suggestion = (validUntil: string | null) =>
        withUntil(
            testEntry('s1', 'general_preferences', 'I like egg nog', {
                status: 'suggested',
                app: 'Claude Code',
            }),
            validUntil
        );
    const acceptFromInbox = () => {
        renderPage();
        const inbox = screen.getByRole('region', { name: 'Suggestions' });
        fireEvent.click(within(inbox).getByRole('button', { name: 'Accept' }));
        return state.mutate.mock.lastCall?.[0];
    };
    const accept = { kind: 'accept', entryId: 's1', version: 1 };
    const dismiss = { kind: 'dismiss', entryId: 's1' };

    it('(a) accepts a permanent suggestion that matches an active entry with a future deadline', () => {
        state.entries = [
            withUntil(
                testEntry('old', 'general_preferences', 'I like egg nog'),
                '2099-01-01T00:00:00.000Z'
            ),
            suggestion(null),
        ];
        expect(acceptFromInbox()).toEqual(accept);
    });

    it('(b) accepts a longer-lived dated suggestion that matches a shorter-lived active entry', () => {
        state.entries = [
            withUntil(
                testEntry('old', 'general_preferences', 'I like egg nog'),
                '2099-01-01T00:00:00.000Z'
            ),
            suggestion('2099-06-01T00:00:00.000Z'),
        ];
        expect(acceptFromInbox()).toEqual(accept);
    });

    it('(c) still treats a permanent saved entry as a duplicate of a dated suggestion', () => {
        state.entries = [
            withUntil(testEntry('old', 'general_preferences', 'I like egg nog'), null),
            suggestion('2099-01-01T00:00:00.000Z'),
        ];
        expect(acceptFromInbox()).toEqual(dismiss);
    });

    it('(c) still treats a saved entry that outlives the suggestion as a duplicate', () => {
        state.entries = [
            withUntil(
                testEntry('old', 'general_preferences', 'I like egg nog'),
                '2099-06-01T00:00:00.000Z'
            ),
            suggestion('2099-01-01T00:00:00.000Z'),
        ];
        expect(acceptFromInbox()).toEqual(dismiss);
    });

    it('(c) still treats a saved entry with the same deadline as a duplicate', () => {
        state.entries = [
            withUntil(
                testEntry('old', 'general_preferences', 'I like egg nog'),
                '2099-01-01T00:00:00.000Z'
            ),
            suggestion('2099-01-01T00:00:00.000Z'),
        ];
        expect(acceptFromInbox()).toEqual(dismiss);
    });
});

// Review 6359258389 items 2-3.
describe('review 6359258389 items 2-3', () => {
    const areaOf = (name: RegExp) => areaButton(name).closest('h3')!.parentElement!;
    const withPurposes = (entry: HcpEntry, permittedPurposes: string[]): HcpEntry => ({
        ...entry,
        classification: { ...entry.classification, permittedPurposes },
    });
    const grantWithPurposes = (
        name: string,
        categories: string[],
        purposes: string[]
    ): HcpGrant => {
        const grant = testGrant(name, categories);
        return {
            ...grant,
            access: grant.access.map(detail => ({
                ...detail,
                purposes: purposes.map(code => ({ code, description: code })),
            })),
        } as HcpGrant;
    };
    const healthAndTalk = (id: string, options: { status?: HcpEntry['record']['status'] } = {}) =>
        withCategories(testEntry(id, 'health_context', 'Uses a screen reader', options), [
            'health_context',
            'general_preferences',
        ]);

    it('hides negative Not shared lines when the entry list is truncated', () => {
        state.truncated = true;
        renderPage();
        expect(screen.queryByText('Not shared')).toBeNull();
        expect(screen.queryByText('Off for every app until you turn it on')).toBeNull();
    });

    it('keeps Seen by lines when the list is truncated', () => {
        state.entries = [testEntry('1', 'general_preferences', 'I like egg nog')];
        state.grants = [testGrant('Claude Code', ['general_preferences'])];
        state.truncated = true;
        renderPage();
        expect(within(areaOf(/How I like to talk/)).getByText('Seen by Claude Code')).toBeTruthy();
    });

    it('still shows Not shared lines when the list is complete', () => {
        renderPage();
        expect(screen.getAllByText('Not shared').length).toBeGreaterThan(0);
        expect(screen.getByText('Off for every app until you turn it on')).toBeTruthy();
    });

    it('does not add an app to Seen by through an expired multi-category entry', () => {
        state.entries = [healthAndTalk('1', { status: 'expired' })];
        state.grants = [testGrant('Claude Code', ['general_preferences'])];
        renderPage();
        expect(within(areaOf(/Access & wellbeing/)).queryByText('Seen by Claude Code')).toBeNull();
    });

    it('does not add an app whose purposes do not overlap the entry purposes', () => {
        state.entries = [withPurposes(healthAndTalk('1'), ['learning'])];
        state.grants = [grantWithPurposes('Claude Code', ['general_preferences'], ['career'])];
        renderPage();
        expect(within(areaOf(/Access & wellbeing/)).queryByText('Seen by Claude Code')).toBeNull();
    });

    it('counts an app whose purposes overlap the entry purposes', () => {
        state.entries = [withPurposes(healthAndTalk('1'), ['learning', 'career'])];
        state.grants = [grantWithPurposes('Claude Code', ['general_preferences'], ['career'])];
        renderPage();
        expect(within(areaOf(/Access & wellbeing/)).getByText('Seen by Claude Code')).toBeTruthy();
    });

    it('counts an app when either side has no purpose restriction', () => {
        state.entries = [healthAndTalk('1')];
        state.grants = [grantWithPurposes('Claude Code', ['general_preferences'], ['career'])];
        renderPage();
        expect(within(areaOf(/Access & wellbeing/)).getByText('Seen by Claude Code')).toBeTruthy();
        cleanup();
        state.entries = [withPurposes(healthAndTalk('1'), ['learning'])];
        state.grants = [testGrant('Nice Robot', ['general_preferences'])];
        renderPage();
        expect(within(areaOf(/Access & wellbeing/)).getByText('Seen by Nice Robot')).toBeTruthy();
    });
});
