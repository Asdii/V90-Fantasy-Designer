import type { Vec2 } from '../model/PatternModel';
import type { Vec3 } from '../../geometry/GemGeometry';
import type { FacetFrame } from '../../geometry/FacetFrame';
import { worldToLocal } from '../../geometry/CoordinateTransforms';
import { designCenterMatchesPlane, type FacetDesignCenter } from '../../geometry/FacetDesignCenter';

export interface PatternReferenceImage {
  readonly id: string;
  readonly dataUrl: string;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  readonly mmPerPixel: number;
  readonly center: Vec2;
  readonly rotationDeg: number;
  readonly opacity: number;
  readonly facetReference?: FacetDesignCenter;
}

export interface ReferenceImageCalibration {
  readonly dataUrl: string;
  readonly naturalWidth: number;
  readonly naturalHeight: number;
  readonly viewportWidth: number;
  readonly viewportHeight: number;
  readonly imageZoom: number;
  readonly imagePan: Vec2;
  readonly referenceDiameterMm: number;
  readonly referenceDiameterPx: number;
  readonly imageRotationDeg?: number;
}

/** Keep an existing photo aligned when the project is resized manually. */
export function scalePatternReferenceImage(image: PatternReferenceImage, factor: number, anchor: Vec3 = { x: 0, y: 0, z: 0 }): PatternReferenceImage {
  if (!Number.isFinite(factor) || factor <= 0) throw new Error('Photo scale must be a positive finite number.');
  return {
    ...image,
    mmPerPixel: image.mmPerPixel * factor,
    center: { x: image.center.x * factor, y: image.center.y * factor },
    facetReference: image.facetReference ? {
      ...image.facetReference,
      position: {
        x: anchor.x + (image.facetReference.position.x - anchor.x) * factor,
        y: anchor.y + (image.facetReference.position.y - anchor.y) * factor,
        z: anchor.z + (image.facetReference.position.z - anchor.z) * factor,
      },
    } : undefined,
  };
}

export function recenterPatternReferenceImage(image: PatternReferenceImage, previous: FacetFrame, next: FacetFrame): PatternReferenceImage {
  if (image.facetReference && !designCenterMatchesPlane(image.facetReference, next.normal)) return image;
  const delta = worldToLocal(next, image.facetReference?.position ?? previous.origin);
  return {
    ...image,
    center: { x: image.center.x + delta.u, y: image.center.y + delta.v },
    facetReference: { position: next.origin, normal: next.normal },
  };
}

export function createPatternReferenceImage(calibration: ReferenceImageCalibration): PatternReferenceImage {
  const containScale = Math.min(
    calibration.viewportWidth / calibration.naturalWidth,
    calibration.viewportHeight / calibration.naturalHeight,
  );
  const screenPixelsPerImagePixel = containScale * calibration.imageZoom;
  const mmPerScreenPixel = calibration.referenceDiameterMm / calibration.referenceDiameterPx;

  return {
    id: crypto.randomUUID(),
    dataUrl: calibration.dataUrl,
    naturalWidth: calibration.naturalWidth,
    naturalHeight: calibration.naturalHeight,
    mmPerPixel: screenPixelsPerImagePixel * mmPerScreenPixel,
    center: {
      x: calibration.imagePan.x * mmPerScreenPixel,
      y: -calibration.imagePan.y * mmPerScreenPixel,
    },
    rotationDeg: calibration.imageRotationDeg ?? 0,
    opacity: 0.38,
  };
}
