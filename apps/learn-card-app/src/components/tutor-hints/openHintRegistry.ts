/**
 * One shared dismissal path for every open tutor hint (LC-2477).
 *
 * Several hints can be open at once (keyboard focus on one, hover on another). A per-hint
 * Escape listener that calls `stopImmediatePropagation()` would let only the first one run, so
 * the registry installs a single capture-phase `keydown` listener while at least one hint is
 * open. One Escape closes every open hint and nothing else: focus stays where it was, and the
 * event never reaches the Ionic session modal, which would also close on Escape.
 */

const openHints = new Set<() => void>();

const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || openHints.size === 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    Array.from(openHints).forEach(close => close());
};

/** Register an open hint's close callback. Returns the function that unregisters it. */
export const registerOpenHint = (close: () => void): (() => void) => {
    if (openHints.size === 0) document.addEventListener('keydown', onKeyDown, true);
    openHints.add(close);
    return () => {
        openHints.delete(close);
        if (openHints.size === 0) document.removeEventListener('keydown', onKeyDown, true);
    };
};
