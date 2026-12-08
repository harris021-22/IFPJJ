import { describe, expect, it } from 'vitest';
import { clampAvatarOffset, computeAvatarCropRect } from '../lib/avatar';

describe('Avatar circular crop geometry', () => {
  const CROP_SIZE = 236;

  it('centers the square crop for landscape, portrait, and square images at zoom 1', () => {
    const landscape = computeAvatarCropRect({
      naturalWidth: 1600,
      naturalHeight: 900,
      cropSize: CROP_SIZE,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
    });
    expect(landscape.size).toBeCloseTo(900, 4);
    expect(landscape.sx).toBeCloseTo(350, 4);
    expect(landscape.sy).toBeCloseTo(0, 4);

    const portrait = computeAvatarCropRect({
      naturalWidth: 900,
      naturalHeight: 1600,
      cropSize: CROP_SIZE,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
    });
    expect(portrait.size).toBeCloseTo(900, 4);
    expect(portrait.sx).toBeCloseTo(0, 4);
    expect(portrait.sy).toBeCloseTo(350, 4);

    const square = computeAvatarCropRect({
      naturalWidth: 1000,
      naturalHeight: 1000,
      cropSize: CROP_SIZE,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
    });
    expect(square.size).toBeCloseTo(1000, 4);
    expect(square.sx).toBeCloseTo(0, 4);
    expect(square.sy).toBeCloseTo(0, 4);
  });

  it('pans sx/sy in the expected direction when dragging the image', () => {
    // Dragging image right (+offsetX) reveals the left side of the image (smaller sx)
    const shiftedRight = computeAvatarCropRect({
      naturalWidth: 1600,
      naturalHeight: 900,
      cropSize: CROP_SIZE,
      zoom: 1,
      offsetX: 50,
      offsetY: 0,
    });
    const centered = computeAvatarCropRect({
      naturalWidth: 1600,
      naturalHeight: 900,
      cropSize: CROP_SIZE,
      zoom: 1,
      offsetX: 0,
      offsetY: 0,
    });
    expect(shiftedRight.sx).toBeLessThan(centered.sx);
    expect(shiftedRight.sy).toBeCloseTo(0, 4);

    // Dragging image left (-offsetX) reveals the right side of the image (larger sx)
    const shiftedLeft = computeAvatarCropRect({
      naturalWidth: 1600,
      naturalHeight: 900,
      cropSize: CROP_SIZE,
      zoom: 1,
      offsetX: -50,
      offsetY: 0,
    });
    expect(shiftedLeft.sx).toBeGreaterThan(centered.sx);

    // Portrait image: dragging down (+offsetY) moves crop toward the top (smaller sy)
    const shiftedDown = computeAvatarCropRect({
      naturalWidth: 900,
      naturalHeight: 1600,
      cropSize: CROP_SIZE,
      zoom: 1,
      offsetX: 0,
      offsetY: 40,
    });
    expect(shiftedDown.sy).toBeLessThan(350);
  });

  it('shrinks crop size with zoom and clamps extreme offsets inside image bounds', () => {
    const zoomed = computeAvatarCropRect({
      naturalWidth: 1500,
      naturalHeight: 1000,
      cropSize: CROP_SIZE,
      zoom: 2.5,
      offsetX: 9999,
      offsetY: -9999,
    });

    expect(zoomed.size).toBeCloseTo(1000 / 2.5, 4);
    expect(zoomed.sx).toBeCloseTo(0, 4);
    expect(zoomed.sy).toBeCloseTo(1000 - zoomed.size, 4);
    expect(zoomed.sx + zoomed.size).toBeLessThanOrEqual(1500.0001);
    expect(zoomed.sy + zoomed.size).toBeLessThanOrEqual(1000.0001);

    const clamped = clampAvatarOffset({
      naturalWidth: 1000,
      naturalHeight: 1000,
      cropSize: CROP_SIZE,
      zoom: 1,
      offsetX: 500,
      offsetY: -500,
    });
    expect(clamped.offsetX).toBe(0);
    expect(clamped.offsetY).toBe(0);
  });
});
