import { describe, expect, it } from 'vitest';
import { createPlaceholderGemGeometry } from './createPlaceholderGemGeometry';
import { createGemGeometryFromIndexedMesh } from './meshBuilder';
import { scaleGemGeometry } from './FacetMeasurement';
import {
  createFacetMeasurementGuide,
  getFacetMeasurementSelection,
  longestFacetMeasurementSelection,
  resolveFacetMeasurementSpan,
  resolveMeasurementAnchor,
  snapToFacetBoundary,
  type FacetMeasurementGuide,
} from './FacetMeasurementSelection';

const square: FacetMeasurementGuide = {
  facetKey: 'square',
  vertices: [{ id: 10, x: 0, y: 0 }, { id: 20, x: 4, y: 0 }, { id: 30, x: 4, y: 4 }, { id: 40, x: 0, y: 4 }],
  edges: [{ a: 10, b: 20 }, { a: 20, b: 30 }, { a: 30, b: 40 }, { a: 40, b: 10 }],
  loops: [[{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }]],
};
const tolerance = { vertex: 0.15, midpoint: 0.1, edge: 0.25 };

describe('STL measurement selection', () => {
  it('snaps to the nearest vertex before an edge, without rounding the vertex', () => {
    expect(snapToFacetBoundary(square, { x: 0.07, y: 0.04 }, tolerance)).toEqual({
      anchor: { a: 10, b: 10, t: 0 }, point: square.vertices[0], kind: 'vertex',
    });
  });

  it('snaps exactly to midpoints and projects other positions onto an edge', () => {
    const middle = snapToFacetBoundary(square, { x: 2.04, y: -0.03 }, tolerance)!;
    expect(middle.kind).toBe('midpoint');
    expect(middle.point).toEqual({ x: 2, y: 0 });
    const along = snapToFacetBoundary(square, { x: 0.8, y: -0.1 }, tolerance)!;
    expect(along.kind).toBe('edge');
    expect(along.point).toEqual({ x: 0.8, y: 0 });
    expect(along.anchor.t).toBeCloseTo(0.2);
  });

  it('does not create free points far from the boundary or snap to internal triangulation', () => {
    expect(snapToFacetBoundary(square, { x: 1, y: 1 }, tolerance)).toBeUndefined();
    expect(snapToFacetBoundary(square, { x: 30, y: 0 }, tolerance)).toBeUndefined();
    expect(resolveMeasurementAnchor(square, { a: 10, b: 30, t: 0.5 })).toBeUndefined();
  });

  it('measures the chosen edge-to-edge span instead of the diagonal', () => {
    const anchors = [{ a: 10, b: 20, t: 0.25 }, { a: 30, b: 40, t: 0.75 }];
    expect(resolveFacetMeasurementSpan(square, { facetKey: square.facetKey, anchors })?.lengthMm).toBeCloseTo(4);
    expect(resolveFacetMeasurementSpan(square, longestFacetMeasurementSelection(square))?.lengthMm).toBeCloseTo(Math.sqrt(32));
  });

  it('rejects coincident, incomplete, stale and invalid selections', () => {
    for (const anchors of [[], [{ a: 10, b: 10, t: 0 }], [{ a: 10, b: 10, t: 0 }, { a: 10, b: 20, t: 0 }]]) {
      expect(resolveFacetMeasurementSpan(square, { facetKey: square.facetKey, anchors })).toBeUndefined();
    }
    for (const t of [-0.01, 1.01, NaN, Infinity]) {
      expect(resolveMeasurementAnchor(square, { a: 10, b: 20, t })).toBeUndefined();
    }
    expect(resolveMeasurementAnchor(square, { a: 999, b: 20, t: 0 })).toBeUndefined();
    expect(resolveFacetMeasurementSpan(square, { facetKey: 'another facet', anchors: longestFacetMeasurementSelection(square).anchors })).toBeUndefined();
  });

  it('restores valid partial selections; old or changed facets fall back to their own longest span', () => {
    const partial = { facetKey: square.facetKey, anchors: [{ a: 10, b: 10, t: 0 }] };
    expect(getFacetMeasurementSelection(square, partial)).toBe(partial);
    expect(getFacetMeasurementSelection(square)).toEqual(longestFacetMeasurementSelection(square));
    expect(getFacetMeasurementSelection(square, { ...partial, facetKey: 'old' })).toEqual(longestFacetMeasurementSelection(square));
  });

  it('retains mesh anchors and fractions when the facet is scaled and its boundary order changes', () => {
    const geometry = createPlaceholderGemGeometry();
    const guide = createFacetMeasurementGuide(geometry, geometry.facets[0]);
    const edge = guide.edges[0];
    const selection = { facetKey: guide.facetKey, anchors: [{ ...edge, t: 0.2 }, { ...edge, t: 0.8 }] };
    const original = resolveFacetMeasurementSpan(guide, selection)!;
    const scaled = scaleGemGeometry(geometry, 3.7);
    const scaledGuide = createFacetMeasurementGuide(scaled, {
      ...scaled.facets[0], boundaryEdges: [...scaled.facets[0].boundaryEdges].reverse(),
      boundaryVertexIndices: [...scaled.facets[0].boundaryVertexIndices].reverse(),
    });
    expect(getFacetMeasurementSelection(scaledGuide, selection)).toBe(selection);
    expect(resolveFacetMeasurementSpan(scaledGuide, selection)?.lengthMm).toBeCloseTo(original.lengthMm * 3.7);
    const other = createFacetMeasurementGuide(scaled, scaled.facets[1]);
    expect(getFacetMeasurementSelection(other, selection).facetKey).toBe(other.facetKey);
  });

  it('measures true planar distance on a rotated STL facet', () => {
    const geometry = createPlaceholderGemGeometry();
    const angle = 0.73;
    const rotated = createGemGeometryFromIndexedMesh(geometry.vertices.map((point) => ({
      x: point.x * Math.cos(angle) - point.z * Math.sin(angle), y: point.y,
      z: point.x * Math.sin(angle) + point.z * Math.cos(angle),
    })), geometry.triangles);
    for (const facet of rotated.facets) {
      const guide = createFacetMeasurementGuide(rotated, facet);
      const edge = guide.edges[0];
      expect(resolveFacetMeasurementSpan(guide, {
        facetKey: guide.facetKey, anchors: [{ ...edge, t: 0 }, { ...edge, t: 1 }],
      })?.lengthMm).toBeCloseTo(2);
    }
  });
});
