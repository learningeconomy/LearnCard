import React from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ShareModal from './ShareModal';

const { generateInvite, initWallet, write, toast } = vi.hoisted(() => ({
    generateInvite: vi.fn(),
    initWallet: vi.fn(),
    write: vi.fn(),
    toast: vi.fn(),
}));

vi.mock('learn-card-base', () => ({
    getLogger: () => ({ info: vi.fn() }),
    useWallet: () => ({ initWallet }),
    useToast: () => ({ presentToast: toast }),
    ToastTypeEnum: { Error: 'error' },
}));
vi.mock('learn-card-base/ui/feedback/AppSpinner', () => ({ AppSpinner: () => null }));
vi.mock('learn-card-base/components/generic/Select', () => ({
    default: ({
        value,
        setValue,
        options,
        placeholder,
    }: {
        value: number;
        setValue: (value: number) => void;
        options: { value: number; displayText: string }[];
        placeholder: string;
    }) => (
        <select aria-label={placeholder} value={value} onChange={e => setValue(+e.target.value)}>
            {options.map(option => (
                <option key={option.value} value={option.value}>
                    {option.displayText}
                </option>
            ))}
        </select>
    ),
}));
vi.mock('@capacitor/clipboard', () => ({ Clipboard: { write } }));
vi.mock('../../config/bootstrapTenantConfig', () => ({
    getAppBaseUrl: () => 'https://learncard.example',
}));

const invite = { challenge: 'example&challenge', profileId: 'sample/profile' };
const fullLink =
    'https://learncard.example/invite?challenge=example%26challenge&profileId=sample%2Fprofile';
const generateButton = () => screen.getByRole('button', { name: /generate invite link/i });
const changeExpiry = (value: number) =>
    fireEvent.change(screen.getByRole('combobox'), { target: { value: String(value) } });

describe('ShareModal invite links', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        initWallet.mockResolvedValue({ invoke: { generateInvite } });
        generateInvite.mockResolvedValue(invite);
        write.mockResolvedValue(undefined);
    });
    afterEach(cleanup);

    it('shows a short preview and copies the full link without changing the button label', async () => {
        render(<ShareModal />);
        fireEvent.click(generateButton());

        const copy = await screen.findByRole('button', { name: 'Copy link' });
        expect(screen.getByText('Invite link ready')).toBeInTheDocument();
        expect(screen.getByText('learncard.example/invite…')).toHaveClass('truncate');
        expect(screen.queryByText(fullLink)).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: /generate invite link/i })).toBeNull();
        expect(screen.getByRole('combobox')).toHaveValue('2592000');
        expect(generateInvite).toHaveBeenCalledWith(expect.any(String), 2592000);

        fireEvent.click(copy);
        await waitFor(() =>
            expect(toast).toHaveBeenCalledWith(
                'Invite link copied to clipboard',
                expect.any(Object)
            )
        );
        expect(write).toHaveBeenCalledWith({ string: fullLink });
        expect(screen.getByRole('button', { name: 'Copy link' })).toBeInTheDocument();
    });

    it('returns to generation when the expiration changes', async () => {
        render(<ShareModal />);
        fireEvent.click(generateButton());
        await screen.findByText('Invite link ready');

        changeExpiry(0);
        expect(screen.queryByText('Invite link ready')).not.toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Copy link' })).not.toBeInTheDocument();
        fireEvent.click(generateButton());

        await screen.findByText('Invite link ready');
        expect(generateInvite).toHaveBeenLastCalledWith(expect.any(String), 0);
    });

    it('ignores an older response after changing expiry and generating again', async () => {
        let resolveOld!: (value: typeof invite) => void;
        generateInvite.mockImplementationOnce(
            () =>
                new Promise<typeof invite>(resolve => {
                    resolveOld = resolve;
                })
        );
        render(<ShareModal />);
        fireEvent.click(generateButton());
        await waitFor(() => expect(generateInvite).toHaveBeenCalledTimes(1));
        expect(screen.getByRole('button', { name: /generating link/i })).toBeDisabled();

        changeExpiry(3600);
        fireEvent.click(generateButton());
        await screen.findByText('Invite link ready');
        await act(async () => resolveOld({ ...invite, challenge: 'stale' }));

        fireEvent.click(screen.getByRole('button', { name: 'Copy link' }));
        await waitFor(() => expect(write).toHaveBeenCalledWith({ string: fullLink }));
        expect(generateInvite).toHaveBeenLastCalledWith(expect.any(String), 3600);
    });

    it('lets the user retry if wallet initialization fails', async () => {
        initWallet.mockRejectedValueOnce(new Error('test failure'));
        render(<ShareModal />);
        fireEvent.click(generateButton());

        await waitFor(() =>
            expect(toast).toHaveBeenCalledWith(
                'Failed to generate invite link',
                expect.objectContaining({ type: 'error' })
            )
        );
        expect(generateButton()).toBeEnabled();
        expect(screen.queryByText('Invite link ready')).not.toBeInTheDocument();
    });

    it('leaves the invite flow hidden when sharing an override link', () => {
        render(<ShareModal overrideShareLink="https://learncard.example/profile" />);
        expect(screen.getByRole('button', { name: 'Share Profile' })).toBeInTheDocument();
        expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: /generate invite link/i })
        ).not.toBeInTheDocument();
    });
});
