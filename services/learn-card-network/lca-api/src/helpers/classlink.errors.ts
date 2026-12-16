import { TRPCError } from '@trpc/server';

export class ClassLinkEmailMissing extends TRPCError {
    readonly messageKey = 'classlink.emailMissing';

    constructor() {
        super({ code: 'BAD_REQUEST', message: 'A verified school email is needed to sign in.' });
        this.name = 'ClassLinkEmailMissing';
    }
}

export class ClassLinkStateIdMissing extends TRPCError {
    readonly messageKey = 'classlink.stateIdMissing';

    constructor() {
        super({
            code: 'BAD_REQUEST',
            message: 'Your student information is unavailable. Contact your district.',
        });
        this.name = 'ClassLinkStateIdMissing';
    }
}

/**
 * ClassLink verified the user but sent no roster ID (`classLink_sourcedId`), which we need to
 * identify the account. Usually an account the district has not rostered.
 */
export class ClassLinkAccountNotRostered extends TRPCError {
    readonly messageKey = 'classlink.accountNotRostered';

    constructor() {
        super({
            code: 'BAD_REQUEST',
            message:
                "Your school hasn't set up this ClassLink account for LearnCard yet. Please contact your school.",
        });
        this.name = 'ClassLinkAccountNotRostered';
    }
}

/**
 * A rejected sign-in code or token. BAD_REQUEST rather than UNAUTHORIZED: a 401 tells the
 * client its own session expired, so it refreshes and resends, replaying a single-use code.
 */
export class ClassLinkTokenInvalid extends TRPCError {
    readonly messageKey = 'classlink.tokenInvalid';

    constructor() {
        super({
            code: 'BAD_REQUEST',
            message: 'We could not verify your sign-in. Please try again.',
        });
        this.name = 'ClassLinkTokenInvalid';
    }
}

/**
 * ClassLink itself could not be reached or answered with a server error (discovery,
 * JWKS or token endpoint network failure, timeout or 5xx). Not the user's fault, so it
 * is not counted toward abuse rate limits, and it is reported (SERVICE_UNAVAILABLE is
 * not in Sentry's ignore list) instead of being hidden as an invalid sign-in.
 */
export class ClassLinkProviderUnavailable extends TRPCError {
    readonly messageKey = 'classlink.providerUnavailable';

    constructor() {
        super({
            code: 'SERVICE_UNAVAILABLE',
            message:
                'School sign-in is temporarily unavailable. Please try again in a few minutes.',
        });
        this.name = 'ClassLinkProviderUnavailable';
    }
}
