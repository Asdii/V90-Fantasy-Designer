import { describe, expect, it } from 'vitest';
import { createPatternReferenceImage, recenterPatternReferenceImage, scalePatternReferenceImage } from './PatternReferenceImage';

describe('createPatternReferenceImage', () => {
  it('keeps the photo attached to the measured model point when changing the design origin', () => {
    const frame = { origin: { x: 0, y: 0, z: 0 }, uAxis: { x: 1, y: 0, z: 0 }, vAxis: { x: 0, y: 1, z: 0 }, normal: { x: 0, y: 0, z: 1 } };
    const image = {
      id: 'photo', dataUrl: 'photo', naturalWidth: 100, naturalHeight: 100,
      mmPerPixel: 0.1, center: { x: 2, y: 1 }, rotationDeg: 12, opacity: 0.38,
      facetReference: { position: { x: 0.5, y: 0.75, z: 0 }, normal: frame.normal },
    };
    const next = { ...frame, origin: { x: 0.3, y: 0.2, z: 0 } };
    const moved = recenterPatternReferenceImage(image, frame, next);
    expect(moved.center.x).toBeCloseTo(2.2);
    expect(moved.center.y).toBeCloseTo(1.55);
    expect(recenterPatternReferenceImage(moved, next, next)).toEqual(moved);
    expect(moved.rotationDeg).toBe(12);
    const scaled = scalePatternReferenceImage(moved, 2, { x: 5, y: 0, z: 0 });
    expect(scaled.facetReference?.position.x).toBeCloseTo(-4.4);
    expect(scaled.center.y).toBeCloseTo(3.1);
    expect(image.center).toEqual({ x: 2, y: 1 });
  });

  it('preserves the calibrated physical scale and image offset', () => {
    const image = createPatternReferenceImage({
      dataUrl: 'data:image/png;base64,test',
      naturalWidth: 1000,
      naturalHeight: 500,
      viewportWidth: 800,
      viewportHeight: 600,
      imageZoom: 2,
      imagePan: { x: 40, y: -20 },
      referenceDiameterMm: 10,
      referenceDiameterPx: 200,
    });

    expect(image.mmPerPixel).toBeCloseTo(0.08);
    expect(image.center).toEqual({ x: 2, y: 1 });
    expect(image.rotationDeg).toBe(0);
    const scaled = scalePatternReferenceImage(image, 2.5);
    expect(scaled.mmPerPixel).toBeCloseTo(0.2);
    expect(scaled.center).toEqual({ x: 5, y: 2.5 });
    expect(scaled.dataUrl).toBe(image.dataUrl);
    expect(scaled.id).toBe(image.id);
    expect(image.center).toEqual({ x: 2, y: 1 });
  });

  it('preserves photo rotation for the pattern overlay', () => {
    const image = createPatternReferenceImage({
      dataUrl: 'data:image/png;base64,test',
      naturalWidth: 100,
      naturalHeight: 100,
      viewportWidth: 500,
      viewportHeight: 500,
      imageZoom: 1,
      imagePan: { x: 0, y: 0 },
      imageRotationDeg: 27,
      referenceDiameterMm: 10,
      referenceDiameterPx: 180,
    });
    expect(image.rotationDeg).toBe(27);
  });
});
