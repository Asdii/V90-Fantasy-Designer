import type { MeasurementPoint } from './FacetMeasurement';
import type { FacetMeasurementSelection } from './FacetMeasurementSelection';

export interface FacetMeasurementSession {
  readonly measurementMode?: 'photo' | 'manual';
  readonly manualLengthInput?: string;
  readonly stlSelection?: FacetMeasurementSelection;
  readonly imageUrl?: string;
  readonly imageSize?: { readonly width: number; readonly height: number };
  readonly imageZoom: number;
  readonly imagePan: MeasurementPoint;
  readonly imageRotationDeg: number;
  readonly referenceDiameterMm: number;
  readonly referenceCenter?: MeasurementPoint;
  readonly points: readonly MeasurementPoint[];
}

/** A real facet span, entered in mm; accept both decimal separators. */
export function parseManualFacetLengthMm(input: string | undefined): number | undefined {
  if (typeof input !== 'string') return undefined;
  const text = input.trim();
  if (!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(text)) return undefined;
  const value = Number(text.replace(',', '.'));
  return Number.isFinite(value) && value > 0 ? value : undefined;
}

export function createDefaultFacetMeasurementSession(): FacetMeasurementSession {
  return {
    imageZoom: 1,
    imagePan: { x: 0, y: 0 },
    imageRotationDeg: 0,
    referenceDiameterMm: 10,
    points: [],
  };
}

export function constrainMeasurementPoint(
  start: MeasurementPoint,
  candidate: MeasurementPoint,
): MeasurementPoint {
  return Math.abs(candidate.x - start.x) >= Math.abs(candidate.y - start.y)
    ? { x: candidate.x, y: start.y }
    : { x: start.x, y: candidate.y };
}
