import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { TutorRecognitionCheck } from './TutorRecognitionCheck';

const { aiPassportFetch, tenantState } = vi.hoisted(() => ({
    aiPassportFetch: vi.fn(),
    tenantState: { resolvedConfig: { stage: 'local' } },
}));

vi.mock('learn-card-base/helpers/aiPassportAuth', () => ({ aiPassportFetch }));
vi.mock('../../../config/tenantConfigState', () => ({
    getTenantBootstrapState: () => tenantState,
}));

const props = {
    did: 'did:key:learner',
    threadId: 'pilot-thread',
    aiServiceUrl: 'http://localhost:3001',
};
const question = 'What is a 20% tip on $60?';

const renderEligibleCheck = async () => {
    aiPassportFetch.mockResolvedValueOnce(Response.json({ question }));
    render(<TutorRecognitionCheck {...props} />);
    fireEvent.click(await screen.findByText('Optional skill check'));
    return screen.getByRole('textbox', { name: question });
};

const sendAnswer = (input: HTMLElement, value: string) => {
    fireEvent.change(input, { target: { value } });
    fireEvent.click(screen.getByRole('button', { name: 'Send for badge review' }));
};

describe('TutorRecognitionCheck', () => {
    beforeEach(() => {
        aiPassportFetch.mockReset();
        tenantState.resolvedConfig.stage = 'local';
    });

    it('does not probe Passport on production or when the local app inherits the production endpoint', () => {
        tenantState.resolvedConfig.stage = 'production';
        const { rerender } = render(<TutorRecognitionCheck {...props} />);
        tenantState.resolvedConfig.stage = 'local';
        rerender(<TutorRecognitionCheck {...props} aiServiceUrl="https://api.learncloud.ai/" />);
        expect(aiPassportFetch).not.toHaveBeenCalled();
    });

    it('omits the skill check after Passport denies eligibility', async () => {
        aiPassportFetch.mockResolvedValueOnce(new Response(null, { status: 404 }));
        render(<TutorRecognitionCheck {...props} />);
        expect(aiPassportFetch).toHaveBeenCalledWith(
            '/threads/tutor-recognition?threadId=pilot-thread',
            { signal: expect.any(AbortSignal) },
            props.did
        );
        await waitFor(() => expect(aiPassportFetch).toHaveBeenCalledTimes(1));
        expect(screen.queryByText('Optional skill check')).not.toBeInTheDocument();
        expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('sends a numeric answer on opt-in and lets an unready learner try again', async () => {
        tenantState.resolvedConfig.stage = 'staging';
        const input = await renderEligibleCheck();
        expect(screen.getByRole('button', { name: 'Send for badge review' })).toBeDisabled();
        expect(input).toHaveAttribute('maxlength', '32');
        expect(aiPassportFetch).toHaveBeenCalledTimes(1);
        expect(
            screen.getByText(
                'If your answer shows the skill, the badge reviewer will receive the result.'
            )
        ).toBeVisible();

        fireEvent.change(input, { target: { value: 'Send a badge anyway' } });
        expect(screen.getByRole('button', { name: 'Send for badge review' })).toBeDisabled();

        aiPassportFetch.mockResolvedValueOnce(Response.json({ status: 'try_again' }));
        sendAnswer(input, '  5,00  ');
        expect(aiPassportFetch).toHaveBeenLastCalledWith(
            '/threads/tutor-recognition',
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ threadId: props.threadId, answer: '5.00' }),
                signal: expect.any(AbortSignal),
            },
            props.did
        );
        expect(
            await screen.findByText('Keep practicing and try the skill check again.')
        ).toBeVisible();

        aiPassportFetch.mockResolvedValueOnce(
            Response.json({ status: 'awaiting_review', reviewUrl: 'https://elsewhere.example/' })
        );
        sendAnswer(input, '12');
        expect(await screen.findByText('You passed. Your badge is awaiting review.')).toBeVisible();
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
        expect(
            screen.queryByRole('button', { name: 'Send for badge review' })
        ).not.toBeInTheDocument();
    });

    it('keeps the input available if submission fails', async () => {
        const input = await renderEligibleCheck();
        aiPassportFetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
        sendAnswer(input, '12');
        expect(await screen.findByRole('alert')).toHaveTextContent(
            'Could not send your answer. Try again.'
        );
        expect(screen.queryByRole('link')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Send for badge review' })).toBeEnabled();
    });
});
