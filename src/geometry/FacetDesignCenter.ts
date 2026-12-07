import type { FacetFrame } from './FacetFrame';
import type { Vec3 } from './GemGeometry';
import { dot, normalize, scale, subtract } from './vectorMath';

/** A fixed model-space origin, independent of facet IDs after a boolean cut. */
export interface FacetDesignCenter {
  readonly position: Vec3;
  readonly normal: Vec3;
}

export function designCenterMatchesPlane(center: FacetDesignCenter, normal: Vec3): boolean {
  return dot(normalize(center.normal), normalize(normal)) >= Math.cos(Math.PI / 1800);
}

export function resolveDesignCenterOrigin(frame: FacetFrame, center?: FacetDesignCenter): Vec3 {
  const automatic = frame.defaultOrigin ?? frame.origin;
  if (!center || !designCenterMatchesPlane(center, frame.normal)) return automatic;
  // Parallel faces share X/Y zero, but each cutter remains on its own plane.
  const distance = dot(subtract(center.position, automatic), frame.normal);
  return subtract(center.position, scale(frame.normal, distance));
}
