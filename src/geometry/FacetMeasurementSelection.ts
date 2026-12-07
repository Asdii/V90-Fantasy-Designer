import type { Facet } from './Facet';
import type { Edge, GemGeometry } from './GemGeometry';
import { createFacetFrame } from './FacetFrame';
import { localToWorld, worldToLocal } from './CoordinateTransforms';
import type { FacetDesignCenter } from './FacetDesignCenter';
import { calculateMaximumMeasurementSpan, type MeasurementPoint, type MeasurementSpan } from './FacetMeasurement';

/** A vertex (a === b), or a fraction along an actual STL boundary edge. */
export interface FacetMeasurementAnchor extends Edge {
  readonly t: number;
}

export interface FacetMeasurementSelection {
  readonly facetKey: string;
  readonly anchors: readonly FacetMeasurementAnchor[];
}

export interface FacetMeasurementGuide {
  readonly facetKey: string;
  readonly vertices: readonly (MeasurementPoint & { readonly id: number })[];
  readonly edges: readonly Edge[];
  readonly loops: readonly (readonly MeasurementPoint[])[];
}

export function createFacetMeasurementGuide(geometry: GemGeometry, facet: Facet): FacetMeasurementGuide {
  const frame = createFacetFrame(geometry, facet);
  const vertexIds = [...new Set(facet.boundaryEdges.flatMap(({ a, b }) => [a, b]))].sort((a, b) => a - b);
  const vertices = vertexIds.map((id) => {
    const local = worldToLocal(frame, geometry.vertices[id]);
    return { id, x: local.u, y: local.v };
  });
  const byId = new Map(vertices.map((point) => [point.id, point]));
  const edges = facet.boundaryEdges.map(({ a, b }) => `${Math.min(a, b)}:${Math.max(a, b)}`).sort();
  return {
    // Coordinates deliberately excluded: uniform scaling keeps the same anchors.
    facetKey: `${facet.id}|${[...facet.triangleIndices].sort((a, b) => a - b).join(',')}|${edges.join(',')}`,
    vertices,
    edges: facet.boundaryEdges,
    loops: facet.boundaryLoops.map((loop) => loop.map((id) => byId.get(id)!)),
  };
}

export function resolveMeasurementAnchor(guide: FacetMeasurementGuide, anchor: FacetMeasurementAnchor): MeasurementPoint | undefined {
  if (!anchor || !Number.isFinite(anchor.t) || anchor.t < 0 || anchor.t > 1) return undefined;
  const a = guide.vertices.find((point) => point.id === anchor.a);
  const b = guide.vertices.find((point) => point.id === anchor.b);
  if (!a || !b) return undefined;
  if (anchor.a !== anchor.b && !guide.edges.some((edge) =>
    (edge.a === anchor.a && edge.b === anchor.b) || (edge.a === anchor.b && edge.b === anchor.a))) return undefined;
  return { x: a.x + (b.x - a.x) * anchor.t, y: a.y + (b.y - a.y) * anchor.t };
}

export function longestFacetMeasurementSelection(guide: FacetMeasurementGuide): FacetMeasurementSelection {
  const span = calculateMaximumMeasurementSpan(guide.vertices);
  const anchors = [span.start, span.end].map((point) => {
    const vertex = guide.vertices.find((candidate) => candidate === point)!;
    return { a: vertex.id, b: vertex.id, t: 0 };
  });
  return { facetKey: guide.facetKey, anchors };
}

/** Old projects retain their original longest-span measurement until edited. */
export function getFacetMeasurementSelection(guide: FacetMeasurementGuide, saved?: FacetMeasurementSelection): FacetMeasurementSelection {
  if (saved?.facetKey === guide.facetKey && Array.isArray(saved.anchors) && saved.anchors.length <= 2
    && saved.anchors.every((anchor) => resolveMeasurementAnchor(guide, anchor))) return saved;
  return longestFacetMeasurementSelection(guide);
}

export function resolveFacetMeasurementSpan(guide: FacetMeasurementGuide, selection: FacetMeasurementSelection): MeasurementSpan | undefined {
  if (selection.facetKey !== guide.facetKey || selection.anchors.length !== 2) return undefined;
  const start = resolveMeasurementAnchor(guide, selection.anchors[0]);
  const end = resolveMeasurementAnchor(guide, selection.anchors[1]);
  if (!start || !end) return undefined;
  const lengthMm = Math.hypot(end.x - start.x, end.y - start.y);
  return Number.isFinite(lengthMm) && lengthMm > 0 ? { start, end, lengthMm } : undefined;
}

export function designCenterFromMeasurement(
  geometry: GemGeometry, facet: Facet, selection: FacetMeasurementSelection,
): FacetDesignCenter {
  const span = resolveFacetMeasurementSpan(createFacetMeasurementGuide(geometry, facet), selection);
  if (!span) throw new Error('Select two different points to set the design center.');
  const frame = createFacetFrame(geometry, facet);
  return {
    position: localToWorld(frame, (span.start.x + span.end.x) / 2, (span.start.y + span.end.y) / 2),
    normal: frame.normal,
  };
}

export interface FacetMeasurementSnap {
  readonly anchor: FacetMeasurementAnchor;
  readonly point: MeasurementPoint;
  readonly kind: 'vertex' | 'midpoint' | 'edge';
}

/** Tolerances are in facet units, converted from screen pixels by the selector. */
export function snapToFacetBoundary(
  guide: FacetMeasurementGuide,
  point: MeasurementPoint,
  tolerance: { readonly vertex: number; readonly midpoint: number; readonly edge: number },
): FacetMeasurementSnap | undefined {
  const distance = (candidate: MeasurementPoint) => Math.hypot(point.x - candidate.x, point.y - candidate.y);
  const vertex = guide.vertices.reduce<(typeof guide.vertices)[number] | undefined>((closest, candidate) =>
    !closest || distance(candidate) < distance(closest) ? candidate : closest, undefined);
  if (vertex && distance(vertex) <= tolerance.vertex) {
    return { anchor: { a: vertex.id, b: vertex.id, t: 0 }, point: vertex, kind: 'vertex' };
  }

  let nearest: FacetMeasurementSnap | undefined;
  let nearestDistance = tolerance.edge;
  let midpoint: FacetMeasurementSnap | undefined;
  let midpointDistance = tolerance.midpoint;
  for (const edge of guide.edges) {
    const a = guide.vertices.find((candidate) => candidate.id === edge.a)!;
    const b = guide.vertices.find((candidate) => candidate.id === edge.b)!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    if (lengthSquared === 0) continue;
    const t = Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared));
    const projected = { x: a.x + dx * t, y: a.y + dy * t };
    if (distance(projected) <= nearestDistance) {
      nearest = { anchor: { ...edge, t }, point: projected, kind: 'edge' };
      nearestDistance = distance(projected);
    }
    const center = { x: a.x + dx / 2, y: a.y + dy / 2 };
    if (distance(center) <= midpointDistance) {
      midpoint = { anchor: { ...edge, t: 0.5 }, point: center, kind: 'midpoint' };
      midpointDistance = distance(center);
    }
  }
  return midpoint ?? nearest;
}
