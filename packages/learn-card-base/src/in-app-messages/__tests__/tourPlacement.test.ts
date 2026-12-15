import { describe, expect, it } from 'vitest';
import { placeTourTooltip } from '../tourPlacement';

const rect = (left: number, top: number, width: number, height: number) => ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
});
const bounds = rect(12, 50, 296, 540);
const card = { width: 180, height: 100 };

describe('spotlight tooltip placement', () => {
    it('centers below the anchor with room for the padded spotlight', () => {
        expect(placeTourTooltip(rect(140, 70, 40, 30), bounds, card)).toEqual({
            left: 70,
            top: 116,
        });
    });
    it('moves above and clamps to the trailing safe edge', () => {
        expect(placeTourTooltip(rect(280, 520, 24, 40), bounds, card)).toEqual({
            left: 128,
            top: 404,
        });
    });
    it('keeps the card inside a short landscape viewport even when neither side fits', () => {
        expect(
            placeTourTooltip(rect(0, 64, 36, 80), rect(32, 18, 360, 144), {
                width: 320,
                height: 144,
            })
        ).toEqual({ left: 32, top: 18 });
    });
});
