/**
 * Module entries a built index.html loads. Plain Vite pages use `<script type="module" src>`;
 * React Router's <Scripts /> imports the manifest, route modules and client entry from an inline
 * module script.
 */
export const moduleEntries = (html: string): string[] => {
    const tags = [...html.matchAll(/<script\b(?=[^>]*type="module")([^>]*)>([\s\S]*?)<\/script>/g)];
    return tags.flatMap(([, attributes, body]) => {
        const src = /\bsrc=["']([^"']+)["']/.exec(attributes!)?.[1];
        if (src) return [src];
        return [...body!.matchAll(/import\s*(?:[^'"()]*?from\s*)?\(?\s*["']([^"']+)["']/g)].map(
            match => match[1]!
        );
    });
};

/** True when every module entry is a packaged `/assets/*.js` file, never a Vite dev module. */
export const isBundledHtml = (html: string): boolean => {
    const entries = moduleEntries(html);
    return entries.length > 0 && entries.every(entry => /^\/assets\/[^/]+\.js$/.test(entry));
};
