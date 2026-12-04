// @vitest-environment jsdom

import React from 'react';
import userEvent from '@testing-library/user-event';
import { render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';

import { BoostGenericCard } from '../BoostGenericCard';

describe('BoostGenericCard accessibility', () => {
    test('supports keyboard focus and activation', async () => {
        const user = userEvent.setup();
        const onClick = vi.fn();

        render(<BoostGenericCard title="Camp Counselor" innerOnClick={onClick} />);

        const card = screen.getByRole('button', { name: /Camp Counselor/ });

        await user.tab();
        expect(document.activeElement).toBe(card);

        await user.keyboard('{Enter}');
        expect(onClick).toHaveBeenCalledOnce();
    });

    test('keeps issuer verification and options outside the credential opener', async () => {
        const user = userEvent.setup();
        const onOpen = vi.fn();
        const onVerify = vi.fn();
        const onOptions = vi.fn();

        render(
            <BoostGenericCard
                title="Camp Counselor"
                issuerName="Camp Pine"
                innerOnClick={onOpen}
                optionsTriggerOnClick={onOptions}
                verifierBadge={
                    <button type="button" onClick={onVerify}>
                        Issuer verification
                    </button>
                }
            />
        );

        const opener = screen.getByRole('button', { name: /Camp Counselor.*Camp Pine/ });
        expect(opener).toBeInstanceOf(HTMLButtonElement);
        expect(
            opener.querySelector('button, a[href], input, select, textarea, [tabindex]')
        ).toBeNull();

        const verifier = screen.getByRole('button', { name: 'Issuer verification' });
        const options = screen.getByRole('button', { name: /more options/i });
        expect(options).toBeInstanceOf(HTMLButtonElement);

        await user.click(verifier);
        await user.click(options);
        expect(onVerify).toHaveBeenCalledOnce();
        expect(onOptions).toHaveBeenCalledOnce();
        expect(onOpen).not.toHaveBeenCalled();

        await user.click(opener);
        expect(onOpen).toHaveBeenCalledOnce();
    });

    test('preserves the staged opener name and identifier while the credential loads', async () => {
        const user = userEvent.setup();
        const onOpen = vi.fn();
        const id = 'wallet-open-capstone-project-test';
        const name = 'Open Capstone Project, Hill Valley High School';
        const props = {
            title: 'Capstone Project',
            issuerName: 'Hill Valley High School',
            innerOnClick: onOpen,
            openButtonAttributes: { id, 'aria-label': name },
        };
        const { rerender } = render(<BoostGenericCard {...props} openDisabled />);

        const disabledOpener = screen.getByRole('button', { name });
        expect(disabledOpener.id).toBe(id);
        expect(disabledOpener.hasAttribute('disabled')).toBe(true);

        await user.click(disabledOpener);
        expect(onOpen).not.toHaveBeenCalled();

        rerender(<BoostGenericCard {...props} />);
        const opener = screen.getByRole('button', { name });
        expect(opener.id).toBe(id);
        expect(opener.hasAttribute('disabled')).toBe(false);

        await user.tab();
        expect(document.activeElement).toBe(opener);
        await user.keyboard(' ');
        expect(onOpen).toHaveBeenCalledOnce();
    });
});
