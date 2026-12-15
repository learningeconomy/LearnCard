export type TourRect = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom' | 'width' | 'height'>;

const clamp = (value: number, min: number, max: number): number =>
    Math.max(min, Math.min(max, value));

/** Position the card in the inset-adjusted viewport, preferring the space below the target. */
export const placeTourTooltip = (
    anchor: TourRect,
    bounds: TourRect,
    card: Pick<TourRect, 'width' | 'height'>
) => {
    const gap = 16;
    const below = anchor.bottom + gap;
    const above = anchor.top - gap - card.height;
    const fitsBelow = below + card.height <= bounds.bottom;
    const roomierBelow = bounds.bottom - anchor.bottom >= anchor.top - bounds.top;
    return {
        left: clamp(
            anchor.left + (anchor.width - card.width) / 2,
            bounds.left,
            bounds.right - card.width
        ),
        top: clamp(
            fitsBelow || (above < bounds.top && roomierBelow) ? below : above,
            bounds.top,
            bounds.bottom - card.height
        ),
    };
};
