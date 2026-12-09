/**
 * Joins a base URL and an absolute path without doubling the slash.
 * `https://host/` + `/oauth/token` and `https://host` + `/oauth/token` both give `https://host/oauth/token`.
 * Strips trailing slashes with a loop, not a regex, because the base comes from environment config.
 */
export const joinUrlPath = (base: string, path: string): string => {
    let end = base.length;
    while (end > 0 && base.charCodeAt(end - 1) === 47) end -= 1;

    return `${base.slice(0, end)}${path.startsWith('/') ? path : `/${path}`}`;
};
