import { describe, expect, it } from 'vitest';
import { createPlaceholderGemGeometry } from '../geometry/createPlaceholderGemGeometry';
import { createFacetFrame } from '../geometry/FacetFrame';
import { createFacetLocalGeometry } from '../geometry/FacetLocalGeometry';
import { localToWorld, worldToLocal } from '../geometry/CoordinateTransforms';
import { createFacetMeasurementGuide, designCenterFromMeasurement } from '../geometry/FacetMeasurementSelection';
import { createLinePrimitive } from '../patterns/model/PatternModel';
import { createDefaultPatternPlacement, patternPlacementToWorldCutPaths } from '../patterns/placement/PatternPlacement';
import { createCutInstructions } from '../grooves/CutHelper';
import { createMicroFantasyJob } from '../integrations/MicroFantasyJob';
import { buildCutHelperSequence } from './CutHelperSequence';
import { rebuildWorkingGemGeometry } from './CutOperations';
import { scaleGemProject } from './scaleGemProject';
import type { CutOperation, GemProject } from './GemProject';

function fixture() {
  const geometry = createPlaceholderGemGeometry();
  const facet = geometry.facets[0];
  const automatic = createFacetFrame(geometry, facet);
  const center = { position: localToWorld(automatic, 0.3, 0.2), normal: facet.normal };
  const local = createFacetLocalGeometry(geometry, facet, center);
  const pattern = { id: 'line', name: 'line', primitives: [createLinePrimitive({ x: -0.4, y: 0 }, { x: 0.4, y: 0 })] };
  const placement = createDefaultPatternPlacement(facet.id);
  const settings = { includedAngleDeg: 90, depthMm: 0.05 };
  const operation: CutOperation = {
    id: 'cut', facetId: facet.id, patternSnapshot: pattern, placement, facetNormal: facet.normal,
    grooveSettings: settings, extentMode: 'patternOnly', cutPathCount: 1,
    worldCutPaths: patternPlacementToWorldCutPaths(pattern, placement, local, 0, 'patternOnly'),
    cutHelper: { localGeometry: local, grooveWidthMm: 0.1, instructions: createCutInstructions(pattern, placement, local, settings, 'patternOnly') },
  };
  const project: GemProject = { version: 1, geometry, sourceGeometry: geometry, designCenter: center, cutOperations: [operation], patterns: {} };
  return { geometry, facet, automatic, center, local, operation, project };
}

describe('persistent design center', () => {
  it('uses the midpoint between snapped edge points, without depending on the facet centroid', () => {
    const { geometry, facet } = fixture();
    const guide = createFacetMeasurementGuide(geometry, facet);
    const edge = guide.edges[0];
    const center = designCenterFromMeasurement(geometry, facet, {
      facetKey: guide.facetKey, anchors: [{ ...edge, t: 0.25 }, { ...edge, t: 0.75 }],
    });
    const a = geometry.vertices[edge.a];
    const b = geometry.vertices[edge.b];
    expect(center.position.x).toBeCloseTo((a.x + b.x) / 2);
    expect(center.position.y).toBeCloseTo((a.y + b.y) / 2);
    expect(center.position.z).toBeCloseTo((a.z + b.z) / 2);
    expect(center.position).not.toEqual(facet.centroid);
  });

  it('places the pattern origin at the chosen center while keeping boundary world coordinates', () => {
    const { geometry, facet, center, local, operation } = fixture();
    expect(local.frame.origin).toEqual(center.position);
    local.boundary.forEach((point, i) => {
      const world = localToWorld(local.frame, point.u, point.v);
      const expected = geometry.vertices[facet.boundaryVertexIndices[i]];
      expect(world.x).toBeCloseTo(expected.x);
      expect(world.y).toBeCloseTo(expected.y);
      expect(world.z).toBeCloseTo(expected.z);
    });
    const [a, b] = operation.worldCutPaths[0].points;
    expect((a.x + b.x) / 2).toBeCloseTo(center.position.x);
    expect((a.y + b.y) / 2).toBeCloseTo(center.position.y);
    expect(operation.cutHelper.instructions[0].distanceFromCenterMm).toBeCloseTo(0);
  });

  it('rebases existing helper steps and mobile export without moving committed cuts', () => {
    const { automatic, operation, center } = fixture();
    const saved = JSON.stringify(operation);
    const next = { ...center, position: localToWorld(automatic, 0.3, -0.2) };
    const steps = buildCutHelperSequence([operation], next);
    expect(steps[0].instruction.distanceFromCenterMm).toBeCloseTo(0.4);
    const world = localToWorld(steps[0].localGeometry.frame, steps[0].instruction.segment.start.u, steps[0].instruction.segment.start.v);
    expect(world.x).toBeCloseTo(operation.worldCutPaths[0].points[0].x);
    expect(world.y).toBeCloseTo(operation.worldCutPaths[0].points[0].y);
    const mobile = createMicroFantasyJob(steps, { jobId: 'center', name: 'center', view: { stepIndex: 0, direction: 'horizontal', orientation: 'zero' } });
    expect(Math.abs(mobile.steps[0].x)).toBeCloseTo(0.4);
    expect(buildCutHelperSequence([operation])[0].instruction.distanceFromCenterMm).toBeCloseTo(0.2);
    expect(JSON.stringify(operation)).toBe(saved);
  });

  it('keeps the same physical zero after CSG splits a facet and after undo', async () => {
    const { geometry, facet, operation, center } = fixture();
    const cut = await rebuildWorkingGemGeometry(geometry, [operation]);
    const remaining = cut.facets.filter((candidate) => candidate.normal.x * facet.normal.x + candidate.normal.y * facet.normal.y + candidate.normal.z * facet.normal.z > 0.99999);
    expect(remaining.length).toBeGreaterThan(0);
    for (const candidate of remaining) {
      const local = createFacetLocalGeometry(cut, candidate, center);
      const zero = worldToLocal(local.frame, center.position);
      expect(zero.u).toBeCloseTo(0);
      expect(zero.v).toBeCloseTo(0);
    }
    const undone = await rebuildWorkingGemGeometry(geometry, []);
    expect(createFacetLocalGeometry(undone, undone.facets[0], center).frame.origin).toEqual(center.position);
  });

  it('scales the center and helper reference together', () => {
    const { project, center } = fixture();
    const scaled = scaleGemProject(project, 7);
    expect(scaled.designCenter?.position.x).toBeCloseTo(center.position.x * 7);
    expect(scaled.designCenter?.position.y).toBeCloseTo(center.position.y * 7);
    const helper = buildCutHelperSequence(scaled.cutOperations, scaled.designCenter);
    expect(helper[0].instruction.distanceFromCenterMm).toBeCloseTo(0);
    expect(helper[0].localGeometry.frame.origin).toEqual(scaled.designCenter?.position);
  });

  it('projects the origin onto parallel faces but leaves other orientations unchanged', () => {
    const { geometry, facet, center } = fixture();
    const parallel = { ...facet, centroid: { ...facet.centroid, z: facet.centroid.z - 0.5 } };
    const frame = createFacetFrame(geometry, parallel, center);
    expect(frame.origin.x).toBeCloseTo(center.position.x);
    expect(frame.origin.y).toBeCloseTo(center.position.y);
    expect(frame.origin.z).toBeCloseTo(parallel.centroid.z);
    const other = geometry.facets.find((candidate) => candidate.normal.x !== 0)!;
    expect(createFacetFrame(geometry, other, center).origin).toEqual(other.centroid);
  });
});
