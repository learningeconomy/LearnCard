/**
 * LC-2419: whether adding held credentials to My info is turned on (LaunchDarkly
 * `enableHcpHeldCredentials`, read by the app and published here). Code in this package that
 * can't call a React hook, such as the credential delete, reads it from here.
 *
 * Off until the app says otherwise, so anything that runs before flags load stays off.
 */
let enabled = false;

export const setHcpHeldCredentialsEnabled = (value: boolean): void => {
    enabled = value;
};

export const isHcpHeldCredentialsEnabled = (): boolean => enabled;
