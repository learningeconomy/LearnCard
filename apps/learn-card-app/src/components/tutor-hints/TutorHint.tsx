import React, { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { registerOpenHint } from './openHintRegistry';

interface TutorHintProps {
    children?: React.ReactNode;
    'data-definition'?: string;
    // Streamdown passes the HAST element. Nodes parsed from raw HTML carry a source
    // `position`; nodes our remark plugin creates don't.
    node?: { properties?: Record<string, unknown>; position?: unknown };
}

// The shared modal overlay (`aside[data-lc-surface]`, e.g. #right-modal) is `position: fixed`
// with z-index 100000, so a popover portaled to document.body at a lower z-index ends up behind
// it. Portal into the overlay that contains the trigger instead, and fall back to body when the
// hint isn't inside a modal.
const MODAL_OVERLAY_SELECTOR = 'aside[data-lc-surface]';

const getPopoverContainer = (trigger: HTMLElement | null): HTMLElement =>
    trigger?.closest<HTMLElement>(MODAL_OVERLAY_SELECTOR) ?? document.body;

const VIEWPORT_MARGIN = 8;
const GAP = 6;
const MAX_POPOVER_WIDTH = 280;
const HOVER_CLOSE_DELAY_MS = 120;

const readDefinition = (props: TutorHintProps): string => {
    const value = props['data-definition'] ?? props.node?.properties?.dataDefinition;
    return typeof value === 'string' ? value : '';
};

/**
 * Inline tutor hint: a subtly marked term that opens a small definition popover on
 * hover, keyboard focus, or tap. LC-2477.
 */
const TutorHint: React.FC<TutorHintProps> = props => {
    // A raw <tutor-hint> tag written by the model is parsed from HTML and has a source
    // position; elements our remark plugin creates from {{term|definition}} have none.
    const definition = props.node?.position ? '' : readDefinition(props);
    const [open, setOpen] = useState(false);
    const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(
        null
    );
    const triggerRef = useRef<HTMLButtonElement>(null);
    const popoverRef = useRef<HTMLDivElement>(null);
    const pinnedRef = useRef(false);
    const pointerFocusRef = useRef(false);
    // How the current pin was created. This is recorded per pin, not inferred from how focus
    // arrived, because a pointer focus can outlive the pointer pin that Escape dismissed.
    const pinSourceRef = useRef<'pointer' | 'keyboard' | null>(null);
    // Set by a pointerdown on the trigger and consumed by the click that follows it.
    const pointerClickRef = useRef(false);
    const hoverTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const popoverId = useId();

    const clearHoverTimer = () => {
        if (hoverTimer.current) {
            clearTimeout(hoverTimer.current);
            hoverTimer.current = null;
        }
    };

    const close = useCallback(() => {
        clearHoverTimer();
        pinnedRef.current = false;
        pinSourceRef.current = null;
        setOpen(false);
    }, []);

    const updatePosition = useCallback(() => {
        const trigger = triggerRef.current;
        const popover = popoverRef.current;
        if (!trigger || !popover) return;
        const rect = trigger.getBoundingClientRect();
        const viewportWidth = window.innerWidth;
        const viewportHeight = window.innerHeight;
        const width = Math.min(MAX_POPOVER_WIDTH, viewportWidth - VIEWPORT_MARGIN * 2);
        const height = popover.offsetHeight;

        let left = rect.left + rect.width / 2 - width / 2;
        left = Math.max(VIEWPORT_MARGIN, Math.min(left, viewportWidth - width - VIEWPORT_MARGIN));

        let top = rect.bottom + GAP;
        if (
            top + height > viewportHeight - VIEWPORT_MARGIN &&
            rect.top - GAP - height >= VIEWPORT_MARGIN
        ) {
            top = rect.top - GAP - height;
        }
        setPosition({ top, left, width });
    }, []);

    useLayoutEffect(() => {
        if (open) updatePosition();
    }, [open, updatePosition, definition]);

    useEffect(() => {
        if (!open) return;
        const onPointerDown = (event: PointerEvent) => {
            const target = event.target as Node | null;
            if (
                target &&
                (triggerRef.current?.contains(target) || popoverRef.current?.contains(target))
            ) {
                return;
            }
            close();
        };
        const onReposition = () => updatePosition();
        // One shared Escape handler closes every open hint and leaves focus alone.
        const unregister = registerOpenHint(close);
        document.addEventListener('pointerdown', onPointerDown, true);
        window.addEventListener('resize', onReposition);
        window.addEventListener('scroll', onReposition, true);
        return () => {
            unregister();
            document.removeEventListener('pointerdown', onPointerDown, true);
            window.removeEventListener('resize', onReposition);
            window.removeEventListener('scroll', onReposition, true);
        };
    }, [open, close, updatePosition]);

    useEffect(() => clearHoverTimer, []);

    // No definition (e.g. a raw <tutor-hint> tag the model wrote itself): render plain text.
    if (!definition) return <>{props.children}</>;

    const term = props.children;

    return (
        <>
            <button
                ref={triggerRef}
                type="button"
                className="tutor-hint-trigger inline cursor-help rounded-sm border-0 bg-transparent p-0 font-[inherit] text-[inherit] leading-[inherit] underline decoration-dotted decoration-grayscale-500 underline-offset-[3px] hover:decoration-grayscale-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
                aria-expanded={open}
                aria-describedby={open ? popoverId : undefined}
                data-tutor-hint="true"
                onPointerEnter={event => {
                    if (event.pointerType !== 'mouse') return;
                    clearHoverTimer();
                    setOpen(true);
                }}
                onPointerLeave={event => {
                    if (event.pointerType !== 'mouse' || pinnedRef.current) return;
                    clearHoverTimer();
                    hoverTimer.current = setTimeout(() => setOpen(false), HOVER_CLOSE_DELAY_MS);
                }}
                onFocus={() => {
                    // Only keyboard focus opens the popover; a tap or click also focuses the
                    // button on some browsers, and that case is handled by onClick.
                    if (!pointerFocusRef.current) setOpen(true);
                }}
                onPointerDown={() => {
                    pointerFocusRef.current = true;
                    pointerClickRef.current = true;
                }}
                onBlur={() => {
                    // A pin from a tap or click should survive a blur, because the outside
                    // pointerdown closes it. A pin from Enter or Space is keyboard activation,
                    // so moving keyboard focus away closes the definition.
                    pointerFocusRef.current = false;
                    pointerClickRef.current = false;
                    if (pinSourceRef.current !== 'pointer') close();
                }}
                onClick={event => {
                    event.preventDefault();
                    clearHoverTimer();
                    // A click that follows a pointerdown on the trigger is a pointer pin. Enter
                    // or Space fires a click with no pointerdown, so that pin is keyboard.
                    const fromPointer = pointerClickRef.current;
                    pointerClickRef.current = false;
                    if (pinnedRef.current) {
                        close();
                        return;
                    }
                    pinnedRef.current = true;
                    pinSourceRef.current = fromPointer ? 'pointer' : 'keyboard';
                    setOpen(true);
                }}
            >
                <span>{term}</span>
                <sup aria-hidden="true" className="ml-[1px] no-underline">
                    <span className="inline-block h-[5px] w-[5px] rounded-full bg-indigo-500 align-middle" />
                </sup>
            </button>
            {open &&
                typeof document !== 'undefined' &&
                createPortal(
                    <div
                        ref={popoverRef}
                        id={popoverId}
                        role="tooltip"
                        data-tutor-hint-popover="true"
                        className="fixed z-[100001] rounded-lg bg-grayscale-800 px-3 py-2 text-sm leading-snug text-white shadow-lg"
                        style={{
                            top: position?.top ?? -9999,
                            left: position?.left ?? -9999,
                            width: position?.width ?? MAX_POPOVER_WIDTH,
                            visibility: position ? 'visible' : 'hidden',
                        }}
                        onPointerEnter={clearHoverTimer}
                        onPointerLeave={event => {
                            if (event.pointerType !== 'mouse' || pinnedRef.current) return;
                            hoverTimer.current = setTimeout(
                                () => setOpen(false),
                                HOVER_CLOSE_DELAY_MS
                            );
                        }}
                    >
                        <span className="font-semibold">{term}</span>
                        <span aria-hidden="true"> — </span>
                        <span>{definition}</span>
                    </div>,
                    getPopoverContainer(triggerRef.current)
                )}
        </>
    );
};

export default TutorHint;
