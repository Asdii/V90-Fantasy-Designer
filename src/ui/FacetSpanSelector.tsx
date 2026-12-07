import { useRef, useState } from 'react';
import type { MeasurementPoint } from '../geometry/FacetMeasurement';
import {
  longestFacetMeasurementSelection,
  resolveFacetMeasurementSpan,
  resolveMeasurementAnchor,
  snapToFacetBoundary,
  type FacetMeasurementAnchor,
  type FacetMeasurementGuide,
  type FacetMeasurementSelection,
  type FacetMeasurementSnap,
} from '../geometry/FacetMeasurementSelection';

interface FacetSpanSelectorProps {
  readonly guide: FacetMeasurementGuide;
  readonly selection: FacetMeasurementSelection;
  readonly onChange: (selection: FacetMeasurementSelection) => void;
  readonly designCenter: MeasurementPoint;
  readonly customCenter: boolean;
  readonly onUseCenter: () => void;
  readonly onResetCenter: () => void;
}

export function FacetSpanSelector({ guide, selection, onChange, designCenter, customCenter, onUseCenter, onResetCenter }: FacetSpanSelectorProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [editingEnd, setEditingEnd] = useState<0 | 1 | undefined>(selection.anchors.length === 1 ? 1 : undefined);
  const [hover, setHover] = useState<FacetMeasurementSnap>();
  const span = resolveFacetMeasurementSpan(guide, selection);
  const bounds = [...guide.vertices, designCenter].reduce((result, point) => ({
    minX: Math.min(result.minX, point.x), maxX: Math.max(result.maxX, point.x),
    minY: Math.min(result.minY, point.y), maxY: Math.max(result.maxY, point.y),
  }), { minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity });
  const width = Math.max(bounds.maxX - bounds.minX, 0.001);
  const height = Math.max(bounds.maxY - bounds.minY, 0.001);
  const size = Math.max(width, height);
  const padding = size * 0.16;
  const outline = guide.loops.map((loop) => `${loop.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${-point.y}`).join(' ')} Z`).join(' ');
  const endpoints = selection.anchors.map((anchor) => resolveMeasurementAnchor(guide, anchor));

  const pick = (anchor: FacetMeasurementAnchor) => {
    if (editingEnd === 1 && selection.anchors[0]) {
      onChange({ facetKey: guide.facetKey, anchors: [selection.anchors[0], anchor] });
      setEditingEnd(undefined);
    } else {
      const anchors = editingEnd === 0 && selection.anchors[1] ? [anchor, selection.anchors[1]] : [anchor];
      onChange({ facetKey: guide.facetKey, anchors });
      setEditingEnd(1);
    }
    setHover(undefined);
  };

  const pointerSnap = (clientX: number, clientY: number) => {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return undefined;
    const point = new DOMPoint(clientX, clientY).matrixTransform(matrix.inverse());
    const pixelsPerMm = Math.hypot(matrix.a, matrix.b);
    if (pixelsPerMm <= 0) return undefined;
    return snapToFacetBoundary(guide, { x: point.x, y: -point.y }, {
      vertex: 12 / pixelsPerMm, midpoint: 8 / pixelsPerMm, edge: 22 / pixelsPerMm,
    });
  };

  return (
    <section className="measurementFacetGuide" aria-label="STL measurement span">
      <div>
        <strong>Choose the span on the STL</strong>
        <span>{span ? `${span.lengthMm.toFixed(3)} mm in the current model` : 'Select two different points on the boundary'}</span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`${bounds.minX - padding} ${-bounds.maxY - padding} ${width + padding * 2} ${height + padding * 2}`}
        preserveAspectRatio="xMidYMid meet"
        role="group"
        aria-label="Facet boundary: select two points to measure"
        onPointerMove={(event) => setHover(pointerSnap(event.clientX, event.clientY))}
        onPointerLeave={() => setHover(undefined)}
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          const snap = pointerSnap(event.clientX, event.clientY);
          if (snap) {
            event.preventDefault();
            pick(snap.anchor);
          }
        }}
      >
        <path className="measurementFacetOutline" d={outline} fillRule="evenodd" />
        {guide.edges.map((edge, index) => {
          const a = resolveMeasurementAnchor(guide, { a: edge.a, b: edge.a, t: 0 })!;
          const b = resolveMeasurementAnchor(guide, { a: edge.b, b: edge.b, t: 0 })!;
          return <line key={`${edge.a}:${edge.b}`} className="measurementEdgeTarget"
            x1={a.x} y1={-a.y} x2={b.x} y2={-b.y} tabIndex={0} role="button"
            aria-label={`Select midpoint of edge ${index + 1}`}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                pick({ ...edge, t: 0.5 });
              }
            }} />;
        })}
        {span ? <line className="measurementSelectedSpan" x1={span.start.x} y1={-span.start.y} x2={span.end.x} y2={-span.end.y} /> : null}
        {guide.vertices.map((point, index) => (
          <circle key={point.id} className="measurementVertex" cx={point.x} cy={-point.y} r={size * 0.012}
            tabIndex={0} role="button" aria-label={`Select vertex ${index + 1}`}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                pick({ a: point.id, b: point.id, t: 0 });
              }
            }} />
        ))}
        {endpoints.map((point, index) => point ? (
          <g className="measurementEndpoint" key={index}>
            <circle cx={point.x} cy={-point.y} r={size * 0.022} />
            <text x={point.x} y={-point.y - size * 0.055} textAnchor="middle" fontSize={size * 0.07}>{index === 0 ? 'A' : 'B'}</text>
          </g>
        ) : null)}
        <g className="measurementDesignCenter" aria-label={customCenter ? 'Custom design center (0, 0)' : 'Automatic design center (0, 0)'}>
          <circle cx={designCenter.x} cy={-designCenter.y} r={size * 0.026} />
          <path d={`M ${designCenter.x - size * 0.045} ${-designCenter.y} h ${size * 0.09} M ${designCenter.x} ${-designCenter.y - size * 0.045} v ${size * 0.09}`} />
          <text x={designCenter.x + size * 0.05} y={-designCenter.y + size * 0.07} fontSize={size * 0.06}>0,0</text>
        </g>
        {hover ? <circle className="measurementSnap" cx={hover.point.x} cy={-hover.point.y} r={size * 0.03} /> : null}
      </svg>
      <div className="patternControls measurementEndpointControls" role="group" aria-label="Edit measurement endpoints">
        <button className={editingEnd === 0 ? 'toolbarButton active' : 'toolbarButton'} aria-pressed={editingEnd === 0} onClick={() => setEditingEnd(0)}>Point A</button>
        <button className={editingEnd === 1 ? 'toolbarButton active' : 'toolbarButton'} aria-pressed={editingEnd === 1} disabled={!selection.anchors[0]} onClick={() => setEditingEnd(1)}>Point B</button>
        <button className="toolbarButton" onClick={() => { onChange(longestFacetMeasurementSelection(guide)); setEditingEnd(undefined); }}>Longest span</button>
      </div>
      <p className="measurementHint" aria-live="polite">
        {editingEnd !== undefined ? `Choose point ${editingEnd === 0 ? 'A' : 'B'}. ` : 'Click an edge to start a new span. '}
        Snap to vertices, edge midpoints or any point along an edge.
        {hover ? ` Snap: ${hover.kind}.` : ''}
      </p>
      <div className="measurementDesignCenterControls">
        <strong>Design center · {customCenter ? 'Custom' : 'Automatic'}</strong>
        <div className="patternControls">
          <button className="toolbarButton" disabled={!span} onClick={onUseCenter}>Use midpoint A–B as center</button>
          <button className="toolbarButton" disabled={!customCenter} onClick={onResetCenter}>Reset center</button>
        </div>
        <span>Choose two vertices or edge points. Their midpoint becomes pattern (0,0) and the Cut Helper reference. Saved cuts stay in place.</span>
      </div>
    </section>
  );
}
