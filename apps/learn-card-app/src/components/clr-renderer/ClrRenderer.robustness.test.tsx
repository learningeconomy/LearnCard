import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { VC } from '@learncard/types';
import {
    normalizeClrTranscriptDisplayModel,
    ClrTranscriptSurface,
} from 'learn-card-base/helpers/credentials/clr/renderer';
import { setLocale } from '../../paraglide/runtime.js';
import { ClrRenderer } from './ClrRenderer';
import ClrTranscriptFullPage from '../clr-transcript/surfaces/ClrTranscriptFullPage';
import { CLR_ROBUSTNESS_CORPUS } from './__fixtures__/clrRobustnessCorpus';
import { CLR_FALLBACK_MAX_ITEMS, getClrFallbackSummary } from './clrFallbackSummary';
import { CLR_RENDER_FAILED } from './ClrRenderBoundary';

const mocks = vi.hoisted(() => ({
    verify: vi.fn(),
    logError: vi.fn(),
    track: vi.fn(),
}));
vi.mock('../../analytics/useOptionalTrack', () => ({ useOptionalTrack: () => mocks.track }));
vi.mock('learn-card-base/helpers/walletHelpers', () => ({
    getBespokeLearnCard: async () => ({ invoke: { verifyCredential: mocks.verify } }),
}));
vi.mock('learn-card-base', () => ({
    useModal: () => ({ newModal: vi.fn(), closeModal: vi.fn() }),
    ModalTypes: { Right: 'right', FullScreen: 'full' },
    CredentialCategoryEnum: { learningHistory: 'learningHistory' },
    useGetProfile: () => ({ data: undefined }),
    isSkillCompetencyAlignment: () => false,
    SkillCompetencyCard: () => null,
    CertificateDisplayIcon: () => null,
    UserProfilePicture: () => null,
    useWallet: () => ({ initWallet: vi.fn() }),
    useConfirmation: () => vi.fn(),
    useGetVCInfo: () => ({ issuerProfileImageElement: null }),
}));
vi.mock('learn-card-base/logging/logger', () => ({
    getLogger: () => ({ error: mocks.logError, warn: vi.fn(), info: vi.fn(), debug: vi.fn() }),
}));
vi.mock('../boost/boost-options-menu/ShareBoostLink', () => ({
    default: () => <button>Share record</button>,
}));

const surfaces = [
    ClrTranscriptSurface.Full,
    ClrTranscriptSurface.Card,
    ClrTranscriptSurface.Embed,
] as const;

beforeEach(() => {
    vi.clearAllMocks();
    mocks.verify.mockResolvedValue({ checks: ['proof'], warnings: [], errors: [] });
    setLocale('en', { reload: false });
});

afterEach(cleanup);

describe('CLR transcript view robustness', () => {
    describe.each(CLR_ROBUSTNESS_CORPUS)('$label', ({ credential }) => {
        it('normalizes without throwing', () => {
            expect(() => normalizeClrTranscriptDisplayModel(credential)).not.toThrow();
        });

        it.each(surfaces)('renders the %s surface in full, without the fallback', surface => {
            const model = normalizeClrTranscriptDisplayModel(credential);
            const { container } = render(
                <ClrRenderer
                    model={model}
                    boost={credential as unknown as VC}
                    options={{ viewer: 'student', surface }}
                />
            );
            expect(screen.queryByTestId('clr-render-fallback')).toBeNull();
            expect(mocks.logError).not.toHaveBeenCalled();
            expect(container.textContent?.length).toBeGreaterThan(0);
        });

        it('renders through the transcript full page with only the display model', () => {
            const model = normalizeClrTranscriptDisplayModel(credential);
            render(
                <ClrTranscriptFullPage model={model} options={{ viewer: 'student' } as never} />
            );
            expect(screen.queryByTestId('clr-render-fallback')).toBeNull();
            expect(mocks.logError).not.toHaveBeenCalled();
        });

        it('has a fallback summary that never throws', () => {
            expect(() => getClrFallbackSummary(credential)).not.toThrow();
        });
    });
});

describe('CLR render fallback', () => {
    const credential = CLR_ROBUSTNESS_CORPUS.find(entry =>
        entry.label.startsWith('records from several issuers')
    )!.credential;

    /** A model whose records throw on access, standing in for any render-time failure. */
    const brokenModel = () => {
        const model = normalizeClrTranscriptDisplayModel(credential);
        return Object.defineProperty({ ...model }, 'records', {
            get: () => {
                throw new TypeError('Cannot read Sample Student grade A');
            },
        });
    };

    it('shows the title, issuer and record names instead of breaking the screen', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        render(
            <ClrRenderer
                model={brokenModel()}
                boost={credential as unknown as VC}
                options={{ viewer: 'student', surface: ClrTranscriptSurface.Full }}
            />
        );
        const fallback = screen.getByTestId('clr-render-fallback');
        expect(within(fallback).getByText('Sample Student Transcript')).toBeTruthy();
        expect(within(fallback).getByText('Issued by Example School District')).toBeTruthy();
        const items = within(fallback)
            .getAllByRole('listitem')
            .map(item => item.textContent);
        expect(items).toEqual(['Dual Enrollment Writing', 'Geometry', 'Art Studio']);
        vi.mocked(console.error).mockRestore();
    });

    it('reports that the fallback rendered with only the error class', () => {
        mocks.track.mockClear();
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        render(
            <ClrRenderer
                model={brokenModel()}
                boost={credential as unknown as VC}
                options={{ viewer: 'student', surface: ClrTranscriptSurface.Full }}
            />
        );
        expect(screen.getByTestId('clr-render-fallback')).toBeTruthy();
        expect(mocks.track).toHaveBeenCalledWith('clr_viewer_fallback_rendered', {
            error_kind: 'type_error',
        });
        expect(JSON.stringify(mocks.track.mock.calls)).not.toContain('Sample Student');
        vi.mocked(console.error).mockRestore();
    });

    it('reports the failure without any credential content', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        render(
            <ClrRenderer
                model={brokenModel()}
                boost={credential as unknown as VC}
                options={{ viewer: 'student', surface: ClrTranscriptSurface.Full }}
            />
        );
        expect(mocks.logError).toHaveBeenCalledTimes(1);
        const [message, error, extra] = mocks.logError.mock.calls[0];
        expect(message).toBe(CLR_RENDER_FAILED);
        expect(error).toBeInstanceOf(Error);
        expect(error.name).toBe('TypeError');
        expect(error.message).toBe(CLR_RENDER_FAILED);
        const reported = JSON.stringify([message, error.message, error.stack, extra]);
        expect(reported).not.toMatch(/Sample Student|grade A|Example School|Geometry/);
        vi.mocked(console.error).mockRestore();
    });

    it('falls back to the display model source when no credential is passed', () => {
        vi.spyOn(console, 'error').mockImplementation(() => undefined);
        render(
            <ClrRenderer
                model={brokenModel()}
                options={{ viewer: 'student', surface: ClrTranscriptSurface.Card }}
            />
        );
        expect(screen.getByText('Sample Student Transcript')).toBeTruthy();
        vi.mocked(console.error).mockRestore();
    });

    it('summarizes defensively', () => {
        expect(getClrFallbackSummary(undefined)).toEqual({ items: [] });
        expect(getClrFallbackSummary('not a credential')).toEqual({ items: [] });

        const cyclic: Record<string, unknown> = { name: 'Cyclic Record' };
        cyclic.credentialSubject = { verifiableCredential: [cyclic] };
        expect(getClrFallbackSummary(cyclic).title).toBe('Cyclic Record');

        const many = {
            credentialSubject: {
                achievement: Array.from({ length: CLR_FALLBACK_MAX_ITEMS + 50 }, (_, i) => ({
                    name: `Course ${i}`,
                })),
            },
        };
        expect(getClrFallbackSummary(many).items).toHaveLength(CLR_FALLBACK_MAX_ITEMS);

        const hostile = Object.defineProperty({}, 'name', {
            get: () => {
                throw new Error('boom');
            },
            enumerable: true,
        });
        expect(getClrFallbackSummary(hostile)).toEqual({ items: [] });
    });
});
