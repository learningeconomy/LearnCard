/**
 * iOS keyboard scroll assist. Ionic's input shims (@ionic/core 8.7.2 `scroll-assist`, iOS only)
 * scrolled a focused `ion-input` / `ion-textarea` above the keyboard once it opened. The app-owned
 * inputs that replaced them are plain `<input>` / `<textarea>` elements inside an `AppContent`
 * scroll area, and WebKit does not scroll that area after the Capacitor Keyboard plugin resizes the
 * web view. So when the keyboard finishes opening, a focused text field that ends up under it (or
 * above the top edge) is scrolled into view.
 */

const TEXT_FIELD =
    'textarea, [contenteditable=""], [contenteditable="true"], input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="reset"]):not([type="range"]):not([type="file"]):not([type="color"]):not([type="hidden"])';

/** Space to keep between the field and the keyboard, like Ionic's scroll-assist padding. */
const KEYBOARD_GAP = 20;

const visibleBottom = (): number => {
    const viewport = window.visualViewport;
    const viewportBottom = viewport ? viewport.offsetTop + viewport.height : Infinity;
    return Math.min(window.innerHeight, viewportBottom);
};

export const scrollFocusedFieldAboveKeyboard = (): void => {
    const field = document.activeElement;
    if (!(field instanceof HTMLElement) || !field.matches(TEXT_FIELD)) return;
    const rect = field.getBoundingClientRect();
    if (rect.top >= 0 && rect.bottom <= visibleBottom() - KEYBOARD_GAP) return;
    field.scrollIntoView({ block: 'center', inline: 'nearest' });
};

let started = false;

/** Starts the scroll assist. Call once, on native iOS only (where Ionic enabled its shims). */
export const startKeyboardScrollAssist = (): void => {
    if (started || typeof window === 'undefined') return;
    started = true;
    window.addEventListener('keyboardDidShow', scrollFocusedFieldAboveKeyboard);
};
