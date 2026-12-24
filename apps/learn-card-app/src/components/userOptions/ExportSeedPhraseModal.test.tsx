// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ExportSeedPhraseModal from './ExportSeedPhraseModal';
import * as m from '../../paraglide/messages.js';

const fixture = vi.hoisted(() => ({
    email: 'demo@example.com' as string | undefined,
    phone: undefined as string | undefined,
    open: vi.fn(),
    close: vi.fn(),
    write: vi.fn(),
    toast: vi.fn(),
}));

vi.mock('learn-card-base', async () => {
    const { getContactEmail } = await vi.importActual<
        typeof import('learn-card-base/helpers/syntheticEmail')
    >('learn-card-base/helpers/syntheticEmail');
    return {
        getContactEmail,
        useCurrentUser: () => ({ privateKey: 'not-a-real-private-key' }),
        useSignInAdapter: () => ({
            getCurrentUser: () => ({ email: fixture.email, phone: fixture.phone }),
        }),
        useModal: () => ({ newModal: fixture.open, closeModal: fixture.close }),
        ModalTypes: { Cancel: 'cancel' },
    };
});
vi.mock('learn-card-base/config/TenantConfigProvider', () => ({
    useBrandingConfig: () => ({ name: 'LearnCard' }),
}));
vi.mock('@capacitor/clipboard', () => ({ Clipboard: { write: fixture.write } }));
vi.mock('learn-card-base/hooks/useToast', () => ({
    ToastTypeEnum: { Error: 'error' },
    useToast: () => ({ presentToast: fixture.toast }),
}));

const type = (value: string) =>
    fireEvent.change(screen.getByRole('textbox'), { target: { value } });
const next = () => screen.getByRole('button', { name: m['profile.export.button']() });
const renderLastModal = () => {
    cleanup();
    render(fixture.open.mock.lastCall?.[0]);
};

afterEach(() => {
    cleanup();
    vi.resetAllMocks();
    fixture.email = 'demo@example.com';
    fixture.phone = undefined;
});

describe('seed phrase export', () => {
    it('requires an exact match and allows cancelling before reaching the masked card', () => {
        render(<ExportSeedPhraseModal />);
        expect(screen.getByRole('textbox', { name: /confirm your account/i })).toBeTruthy();
        expect(
            screen.getByRole('textbox', { description: /type demo@example.com to continue/i })
        ).toBeTruthy();
        expect(next().hasAttribute('disabled')).toBe(true);
        type('Demo@example.com');
        expect(next().hasAttribute('disabled')).toBe(true);
        type('demo@example.com');
        fireEvent.click(next());
        expect(fixture.open).toHaveBeenCalledTimes(1);
        renderLastModal();
        expect(screen.getByRole('heading', { name: /reveal seed phrase/i })).toBeTruthy();
        expect(screen.getByText(/make sure no one can see your screen/i)).toBeTruthy();
        expect(screen.queryByRole('textbox')).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: m['profile.export.cancel']() }));
        expect(fixture.close).toHaveBeenCalledTimes(2);
        expect(fixture.open).toHaveBeenCalledTimes(1);
    });

    it.each([true, false])(
        'keeps reveal and copy confirmation separate (copy error: %s)',
        async fails => {
            fixture.email = undefined;
            fixture.phone = '+15550102030';
            if (fails) fixture.write.mockRejectedValue(new Error('mock permission error'));
            render(<ExportSeedPhraseModal />);
            type(fixture.phone);
            fireEvent.click(next());
            renderLastModal();
            fireEvent.click(screen.getByRole('button', { name: m['profile.export.button']() }));
            renderLastModal();
            const field = screen.getByRole<HTMLTextAreaElement>('textbox');
            expect(field.value).toMatch(/^•+$/);
            fireEvent.click(screen.getByRole('button', { name: m['profile.seed.reveal']() }));
            expect(field.value).toBe('not-a-real-private-key');
            fireEvent.click(screen.getByRole('button', { name: m['profile.seed.hide']() }));
            expect(field.value).toMatch(/^•+$/);
            fireEvent.click(screen.getByRole('button', { name: m['recovery.copyToClipboard']() }));
            expect(fixture.write).not.toHaveBeenCalled();
            renderLastModal();
            fireEvent.click(screen.getByRole('button', { name: m['profile.export.confirm']() }));
            expect(fixture.write).toHaveBeenCalledWith({ string: 'not-a-real-private-key' });
            await waitFor(() =>
                expect(fixture.toast).toHaveBeenCalledWith(
                    fails ? m['profile.seed.copyFailedToast']() : m['profile.seed.copiedToast'](),
                    expect.objectContaining({ hasDismissButton: true })
                )
            );
        }
    );

    it('uses the localized fallback without a contact email or phone', () => {
        fixture.email = undefined;
        render(<ExportSeedPhraseModal />);
        type(m['profile.export.fallbackPhrase']());
        expect(next().hasAttribute('disabled')).toBe(false);
    });
});
