import { environment } from '@environment';
import { DeliveryService, Notification } from '../delivery.service';
import { getSmsBody } from '../helpers/sms.helpers';

// Twilio's Messages API, called directly. The twilio SDK added ~3 MB to the brain Lambda
// bundle (parsed on every cold start) for this one request.
// https://www.twilio.com/docs/messaging/api/message-resource#create-a-message-resource
const TWILIO_API = 'https://api.twilio.com/2010-04-01';

export class TwilioAdapter implements DeliveryService {
    private readonly messagesUrl: string;
    private readonly authorization: string;

    constructor(accountSid: string, authToken: string) {
        this.messagesUrl = `${TWILIO_API}/Accounts/${encodeURIComponent(accountSid)}/Messages.json`;
        this.authorization = `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`;
    }

    public async send(notification: Notification): Promise<void> {
        const { contactMethod } = notification;

        const body = getSmsBody(notification);
        if (!body) {
            throw new Error(
                'Failed to generate SMS body. Template not found: ' + notification.templateId
            );
        }
        try {
            const response = await fetch(this.messagesUrl, {
                method: 'POST',
                headers: {
                    Authorization: this.authorization,
                    'Content-Type': 'application/x-www-form-urlencoded',
                    Accept: 'application/json',
                },
                // Same form fields the twilio SDK sent; an unset From is omitted, as it did.
                body: new URLSearchParams({
                    Body: body,
                    ...(environment.TWILIO_FROM_NUMBER && { From: environment.TWILIO_FROM_NUMBER }),
                    To: contactMethod.value,
                }),
            });
            if (!response.ok) {
                // Twilio errors are JSON: { code, message, more_info, status }.
                throw new Error(`Twilio ${response.status}: ${await response.text()}`);
            }
        } catch (error) {
            console.error('Twilio API Error:', error);
            throw new Error('Failed to send SMS via Twilio.');
        }
    }
}
