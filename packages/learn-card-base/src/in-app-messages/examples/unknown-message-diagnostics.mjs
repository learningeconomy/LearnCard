/** Record only fixed categories; diagnostics must never replace the original failure. */
export const recordUnknownMessageFailure = async (v, page) => {
    try {
        const pathname = new URL(page.url()).pathname;
        const category = ['/wallet', '/dashboard', '/passport'].includes(pathname)
            ? 'home'
            : pathname === '/login'
              ? 'login'
              : pathname === '/m' || pathname.startsWith('/m/')
                ? 'message'
                : 'other';
        await v.step(null, `unknown-message-route-${category}`, () => {});
    } catch {
        // The page or evidence writer may already be unavailable.
    }
    try {
        // Match the assertion's default accessible-role locator exactly. Only consult
        // includeHidden to distinguish excluded dialogs from no dialogs at all.
        const matched = await page.getByRole('dialog').count();
        const category = matched
            ? 'matched'
            : (await page.getByRole('dialog', { includeHidden: true }).count())
              ? 'excluded'
              : 'none';
        await v.step(null, `unknown-message-dialog-${category}`, () => {});
    } catch {
        // Preserve the failure if the page closes during diagnostics.
    }
};
