export const generatePK = async (str: string) => {
    const msgUint8 = new TextEncoder().encode(str); // encode as (utf-8) Uint8Array
    const hashBuffer = await crypto.subtle.digest('SHA-256', msgUint8); // hash the message
    const hashArray = Array.from(new Uint8Array(hashBuffer)); // convert buffer to byte array
    const hashHex = hashArray.map(b => b.toString(16).padStart(2, '0')).join(''); // convert bytes to hex string
    return hashHex;
};

export const WEB_DEMO_EMAIL = 'demo@learningeconomy.io';

/** Legacy public demo identity. Keep it stable so both clients open the same Passport. */
export const generateWebDemoKey = (email = WEB_DEMO_EMAIL): Promise<string> =>
    generatePK(`${email}password123`);
