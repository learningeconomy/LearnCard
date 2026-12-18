import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import InviteLinkModal from './InviteLinkModal';

const { write, toast, url } = vi.hoisted(() => ({
    write: vi.fn().mockResolvedValue(undefined),
    toast: vi.fn(),
    url: `https://learncard.example/invite?challenge=${'x'.repeat(250)}&profileId=test`,
}));

vi.mock('@capacitor/clipboard', () => ({ Clipboard: { write } }));
vi.mock('learn-card-base', () => ({
    useToast: () => ({ presentToast: toast }),
    ToastTypeEnum: { Error: 'error' },
}));
vi.mock('learn-card-base/ui/feedback/AppSpinner', () => ({ AppSpinner: () => null }));
vi.mock('../../../hooks/useInviteLink', () => ({
    useInviteLink: () => ({ data: { url }, isLoading: false, isError: false }),
}));

afterEach(cleanup);

it('keeps the long invite on one line without shortening the copied URL', async () => {
    render(<InviteLinkModal />);

    expect(screen.getByText(url)).toHaveClass('min-w-0', 'truncate');
    expect(screen.getByText(url)).toHaveAttribute('dir', 'ltr');
    fireEvent.click(screen.getByTestId('invite-copy-link'));

    await waitFor(() => expect(toast).toHaveBeenCalled());
    expect(write).toHaveBeenCalledWith({ string: url });
});
