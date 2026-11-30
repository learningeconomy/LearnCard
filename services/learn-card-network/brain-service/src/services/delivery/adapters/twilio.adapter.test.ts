import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Notification } from '../delivery.service';

vi.mock('@environment', () => ({ environment: { TWILIO_FROM_NUMBER: '+15550000000' } }));
vi.mock('../helpers/sms.helpers', () => ({
    getSmsBody: (notification: Notification) =>
        notification.templateId === 'missing' ? undefined : 'Your code is 123456',
}));
import { TwilioAdapter } from './twilio.adapter';

const notification: Notification = {
    contactMethod: { type: 'phone', value: '+15551234567' },
    templateId: 'contact-method-verification',
    templateModel: {},
};

const fetchMock = vi.fn();

beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

describe('TwilioAdapter', () => {
    it('creates a message through the Twilio Messages API', async () => {
        fetchMock.mockResolvedValue(new Response('{"sid":"SM1"}', { status: 201 }));

        await new TwilioAdapter('AC123', 'secret').send(notification);

        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0]!;
        expect(url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
        expect(init.method).toBe('POST');
        expect(init.headers.Authorization).toBe(
            `Basic ${Buffer.from('AC123:secret').toString('base64')}`
        );
        expect(init.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
        expect(Object.fromEntries(init.body as URLSearchParams)).toEqual({
            Body: 'Your code is 123456',
            From: '+15550000000',
            To: '+15551234567',
        });
    });

    it('throws the existing error when Twilio rejects the message', async () => {
        fetchMock.mockResolvedValue(
            new Response('{"code":21211,"message":"Invalid To number"}', { status: 400 })
        );

        await expect(new TwilioAdapter('AC123', 'secret').send(notification)).rejects.toThrow(
            'Failed to send SMS via Twilio.'
        );
    });

    it('throws the existing error when the request fails', async () => {
        fetchMock.mockRejectedValue(new TypeError('fetch failed'));

        await expect(new TwilioAdapter('AC123', 'secret').send(notification)).rejects.toThrow(
            'Failed to send SMS via Twilio.'
        );
    });

    it('does not call Twilio without an SMS template', async () => {
        await expect(
            new TwilioAdapter('AC123', 'secret').send({ ...notification, templateId: 'missing' })
        ).rejects.toThrow('Template not found: missing');
        expect(fetchMock).not.toHaveBeenCalled();
    });
});
