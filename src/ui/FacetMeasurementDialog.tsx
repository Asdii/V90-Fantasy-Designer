import { useEffect, useMemo, useRef, useState } from 'react';
import {
  calculateMeasuredLengthMm,
  MEASUREMENT_PIXELS_PER_MM,
  type MeasurementPoint,
} from '../geometry/FacetMeasurement';
import {
  getFacetMeasurementSelection,
  resolveFacetMeasurementSpan,
  type FacetMeasurementGuide,
  type FacetMeasurementSelection,
} from '../geometry/FacetMeasurementSelection';
import { FacetSpanSelector } from './FacetSpanSelector';
import {
  constrainMeasurementPoint,
  parseManualFacetLengthMm,
  type FacetMeasurementSession,
} from '../geometry/FacetMeasurementSession';
import {
  createPatternReferenceImage,
  type PatternReferenceImage,
} from '../patterns/editor/PatternReferenceImage';

export interface FacetMeasurementResult {
  readonly measuredLengthMm: number;
  readonly stlSelection: FacetMeasurementSelection;
  readonly referenceImage?: PatternReferenceImage;
}

interface FacetMeasurementDialogProps {
  readonly facetId: number;
  readonly facetGuide: FacetMeasurementGuide;
  readonly designCenter: MeasurementPoint;
  readonly customCenter: boolean;
  readonly onDesignCenterChange: (selection?: FacetMeasurementSelection) => void;
  readonly session: FacetMeasurementSession;
  readonly statusMessage?: string;
  readonly onSessionChange: (session: FacetMeasurementSession) => void;
  readonly onApply: (result: FacetMeasurementResult) => void;
  readonly onClose: () => void;
}

type MeasurementTool = 'move' | 'circle' | 'measure';
type MeasurementDrag =
  | { readonly type: 'image'; readonly pointerId: number; readonly x: number; readonly y: number; readonly panX: number; readonly panY: number }
  | { readonly type: 'circle'; readonly pointerId: number; readonly x: number; readonly y: number; readonly centerX: number; readonly centerY: number };

export function FacetMeasurementDialog({
  facetId,
  facetGuide,
  designCenter,
  customCenter,
  onDesignCenterChange,
  session,
  statusMessage,
  onSessionChange,
  onApply,
  onClose,
}: FacetMeasurementDialogProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<MeasurementDrag | undefined>(undefined);
  const [tool, setTool] = useState<MeasurementTool>('move');
  const {
    imageUrl,
    imageSize,
    imageZoom,
    imagePan,
    imageRotationDeg,
    referenceDiameterMm,
    referenceCenter,
    points,
  } = session;
  const referenceDiameterPx = referenceDiameterMm * MEASUREMENT_PIXELS_PER_MM;
  const manualMode = session.measurementMode === 'manual';
  const manualLengthInput = typeof session.manualLengthInput === 'string' ? session.manualLengthInput : '';
  const updateSession = (patch: Partial<FacetMeasurementSession>) => onSessionChange({ ...session, ...patch });
  const stlSelection = getFacetMeasurementSelection(facetGuide, session.stlSelection);
  const modelSpan = resolveFacetMeasurementSpan(facetGuide, stlSelection);
  const modelFacetLengthMm = modelSpan?.lengthMm ?? 0;
  const spanSelector = <FacetSpanSelector key={facetGuide.facetKey} guide={facetGuide} selection={stlSelection}
    designCenter={designCenter} customCenter={customCenter}
    onUseCenter={() => onDesignCenterChange(stlSelection)} onResetCenter={() => onDesignCenterChange()}
    onChange={(selection) => updateSession({ stlSelection: selection })} />;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  const measuredLengthMm = useMemo(() => {
    if (manualMode) return parseManualFacetLengthMm(manualLengthInput);
    if (points.length !== 2) {
      return undefined;
    }
    return calculateMeasuredLengthMm(points[0], points[1], referenceDiameterMm, referenceDiameterPx);
  }, [manualMode, manualLengthInput, points, referenceDiameterMm, referenceDiameterPx]);
  const canApply = measuredLengthMm !== undefined && measuredLengthMm > 0
    && Number.isFinite(modelFacetLengthMm) && modelFacetLengthMm > 0
    && Number.isFinite(measuredLengthMm / modelFacetLengthMm) && measuredLengthMm / modelFacetLengthMm > 0
    && (manualMode || Boolean(imageUrl && imageSize));

  const handleImage = (file?: File) => {
    if (!file) {
      return;
    }
    const reader = new FileReader();
    reader.addEventListener('load', () => {
      if (typeof reader.result !== 'string') {
        return;
      }
      onSessionChange({
        measurementMode: 'photo',
        manualLengthInput: session.manualLengthInput,
        stlSelection,
        imageUrl: reader.result,
        imageZoom: 1,
        imagePan: { x: 0, y: 0 },
        imageRotationDeg: 0,
        referenceDiameterMm: 10,
        points: [],
      });
    });
    reader.readAsDataURL(file);
  };

  const applyMeasurement = () => {
    if (!canApply || measuredLengthMm === undefined) return;
    if (manualMode) {
      onApply({ measuredLengthMm, stlSelection });
      return;
    }
    const rect = viewportRef.current?.getBoundingClientRect();
    if (!measuredLengthMm || !imageUrl || !imageSize || !rect || rect.width <= 0 || rect.height <= 0) {
      return;
    }
    const imageCenter = { x: rect.width / 2 + imagePan.x, y: rect.height / 2 + imagePan.y };
    const measurementCenter = {
      x: (points[0].x + points[1].x) / 2,
      y: (points[0].y + points[1].y) / 2,
    };
    onApply({
      measuredLengthMm,
      stlSelection,
      referenceImage: createPatternReferenceImage({
        dataUrl: imageUrl,
        naturalWidth: imageSize.width,
        naturalHeight: imageSize.height,
        viewportWidth: rect.width,
        viewportHeight: rect.height,
        imageZoom,
        imagePan: { x: imageCenter.x - measurementCenter.x, y: imageCenter.y - measurementCenter.y },
        imageRotationDeg,
        referenceDiameterMm,
        referenceDiameterPx,
      }),
    });
  };

  const localPoint = (clientX: number, clientY: number): MeasurementPoint | undefined => {
    const rect = viewportRef.current?.getBoundingClientRect();
    return rect ? { x: clientX - rect.left, y: clientY - rect.top } : undefined;
  };

  return (
    <div className="cutHelperBackdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <section className="measurementDialog" role="dialog" aria-modal="true" aria-labelledby="measurement-title">
        <header className="cutHelperHeader">
          <div>
            <h2 id="measurement-title">Measure Facet</h2>
            <p>Facet {facetId} · {modelSpan ? `selected span ${modelFacetLengthMm.toFixed(3)} mm` : 'choose two points on the STL'}</p>
          </div>
          <button className="toolbarButton" onClick={onClose}>Close</button>
        </header>

        <div className="measurementBody">
          {manualMode ? (
            <div className="measurementManualPreview">
              {spanSelector}
            </div>
          ) : (
            <div
              ref={viewportRef}
              className={`measurementViewport measurementTool-${tool}`}
              onPointerDown={(event) => {
                const point = localPoint(event.clientX, event.clientY);
                if (!point) {
                  return;
                }
                if (tool === 'measure') {
                  if (points.length === 1) {
                    updateSession({ points: [points[0], constrainMeasurementPoint(points[0], point)] });
                  } else {
                    updateSession({ points: [point] });
                  }
                  return;
                }
                event.currentTarget.setPointerCapture(event.pointerId);
                if (tool === 'circle') {
                  const rect = event.currentTarget.getBoundingClientRect();
                  const center = referenceCenter ?? { x: rect.width / 2, y: rect.height / 2 };
                  dragRef.current = { type: 'circle', pointerId: event.pointerId, x: event.clientX, y: event.clientY, centerX: center.x, centerY: center.y };
                } else {
                  dragRef.current = { type: 'image', pointerId: event.pointerId, x: event.clientX, y: event.clientY, panX: imagePan.x, panY: imagePan.y };
                }
              }}
              onPointerMove={(event) => {
                const drag = dragRef.current;
                if (!drag || drag.pointerId !== event.pointerId) {
                  return;
                }
                if (drag.type === 'circle') {
                  updateSession({ referenceCenter: {
                    x: drag.centerX + event.clientX - drag.x,
                    y: drag.centerY + event.clientY - drag.y,
                  } });
                } else {
                  updateSession({ imagePan: {
                    x: drag.panX + event.clientX - drag.x,
                    y: drag.panY + event.clientY - drag.y,
                  } });
                }
              }}
              onPointerUp={(event) => {
                if (dragRef.current?.pointerId === event.pointerId) {
                  dragRef.current = undefined;
                  event.currentTarget.releasePointerCapture(event.pointerId);
                }
              }}
            >
              <svg className="measurementGrid" aria-hidden="true">
                <defs>
                  <pattern id="measurement-minor-grid" width={MEASUREMENT_PIXELS_PER_MM} height={MEASUREMENT_PIXELS_PER_MM} patternUnits="userSpaceOnUse">
                    <path d={`M ${MEASUREMENT_PIXELS_PER_MM} 0 L 0 0 0 ${MEASUREMENT_PIXELS_PER_MM}`} />
                  </pattern>
                  <pattern id="measurement-major-grid" width={MEASUREMENT_PIXELS_PER_MM * 5} height={MEASUREMENT_PIXELS_PER_MM * 5} patternUnits="userSpaceOnUse">
                    <rect width={MEASUREMENT_PIXELS_PER_MM * 5} height={MEASUREMENT_PIXELS_PER_MM * 5} fill="url(#measurement-minor-grid)" />
                    <path d={`M ${MEASUREMENT_PIXELS_PER_MM * 5} 0 L 0 0 0 ${MEASUREMENT_PIXELS_PER_MM * 5}`} />
                  </pattern>
                </defs>
                <rect width="100%" height="100%" fill="url(#measurement-major-grid)" />
                <line x1="50%" y1="0" x2="50%" y2="100%" className="measurementGridAxis vertical" />
                <line x1="0" y1="50%" x2="100%" y2="50%" className="measurementGridAxis horizontal" />
              </svg>
              {imageUrl ? (
                <img
                  src={imageUrl}
                  alt="Measurement reference"
                  draggable={false}
                  onLoad={(event) => updateSession({ imageSize: { width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight } })}
                  style={{ transform: `translate(${imagePan.x}px, ${imagePan.y}px) rotate(${imageRotationDeg}deg) scale(${imageZoom})` }}
                />
              ) : (
                <div className="measurementPlaceholder">Load a photograph containing a circular reference.</div>
              )}
              <svg className="measurementOverlay" aria-label="Reference circle and facet measurement">
                <circle cx={referenceCenter?.x ?? '50%'} cy={referenceCenter?.y ?? '50%'} r={referenceDiameterPx / 2} className="measurementReferenceCircle" />
                {points.length === 2 ? (
                  <line x1={points[0].x} y1={points[0].y} x2={points[1].x} y2={points[1].y} className="measurementLine" />
                ) : null}
                {points.map((point, index) => <circle key={index} cx={point.x} cy={point.y} r="5" className="measurementPoint" />)}
              </svg>
            </div>
          )}

          <aside className="measurementControls">
            <div className="patternControls measurementMethods" role="group" aria-label="Measurement method">
              <button className={!manualMode ? 'toolbarButton active' : 'toolbarButton'} aria-pressed={!manualMode} onClick={() => updateSession({ measurementMode: 'photo' })}>From photo</button>
              <button className={manualMode ? 'toolbarButton active' : 'toolbarButton'} aria-pressed={manualMode} onClick={() => updateSession({ measurementMode: 'manual' })}>Enter size</button>
            </div>
            {manualMode ? (
              <>
                <label className="measurementControl measurementNumberControl">
                  <span>Selected span (mm)</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={manualLengthInput}
                    placeholder="e.g. 25.5"
                    aria-describedby="manual-measurement-hint"
                    aria-invalid={manualLengthInput.trim() !== '' && measuredLengthMm === undefined}
                    onChange={(event) => updateSession({ manualLengthInput: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        applyMeasurement();
                      }
                    }}
                  />
                  <span className="measurementUnit" aria-hidden="true">mm</span>
                </label>
                <p className="measurementHint" id="manual-measurement-hint">Enter the real length of the highlighted span, from one end to the other. No photo is needed. Scale STL resizes the entire model and its existing cuts.</p>
                {manualLengthInput.trim() !== '' && measuredLengthMm === undefined ? (
                  <p className="measurementHint" role="alert">Enter a number greater than 0 in millimeters.</p>
                ) : null}
              </>
            ) : (
              <>
                {spanSelector}
                <label className="fileButton toolbarButton measurementFileButton">
                  Load photo
                  <input type="file" accept="image/*" onChange={(event) => handleImage(event.target.files?.[0])} />
                </label>
                <div className="patternControls" role="group" aria-label="Measurement tool">
                  <button className={tool === 'move' ? 'toolbarButton active' : 'toolbarButton'} onClick={() => setTool('move')}>Move photo</button>
                  <button className={tool === 'circle' ? 'toolbarButton active' : 'toolbarButton'} onClick={() => setTool('circle')}>Move circle</button>
                  <button className={tool === 'measure' ? 'toolbarButton active' : 'toolbarButton'} disabled={!imageUrl} onClick={() => setTool('measure')}>Measure</button>
                </div>
                <RangeControl label="Photo scale" value={imageZoom} min={0.2} max={5} step={0.01} onChange={(value) => updateSession({ imageZoom: value })} />
                <RangeControl label="Photo rotation" value={imageRotationDeg} min={-180} max={180} step={0.1} suffix="deg" onChange={(value) => updateSession({ imageRotationDeg: value })} />
                <RangeControl label="Virtual circle diameter" value={referenceDiameterMm} min={1} max={30} step={0.1} suffix="mm" onChange={(value) => updateSession({ referenceDiameterMm: value })} />
                <p className="measurementHint">Match the virtual circle to the photo reference. Then mark the two ends of the highlighted span. The measurement locks to the nearest horizontal or vertical axis.</p>
              </>
            )}
            <dl className="measurementResult">
              <dt>Real span A–B</dt>
              <dd>{measuredLengthMm ? `${measuredLengthMm.toFixed(3)} mm` : manualMode ? 'Enter a size' : 'Select two points'}</dd>
              <dt>Model span A–B</dt>
              <dd>{modelSpan ? `${modelFacetLengthMm.toFixed(3)} mm` : 'Select two different STL points'}</dd>
              <dt>Scale factor</dt>
              <dd>{canApply ? (measuredLengthMm! / modelFacetLengthMm).toFixed(6) : '—'}</dd>
            </dl>
            {statusMessage ? <p className="measurementNotice" role="status">{statusMessage}</p> : null}
            <div className="measurementActions">
              {!manualMode ? <button className="toolbarButton" disabled={points.length === 0} onClick={() => updateSession({ points: [] })}>Clear points</button> : null}
              <button
                className="toolbarButton active"
                disabled={!canApply}
                onClick={applyMeasurement}
              >
                Scale STL
              </button>
            </div>
          </aside>
        </div>
      </section>
    </div>
  );
}

function RangeControl({ label, value, min, max, step, suffix, onChange }: {
  readonly label: string;
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly suffix?: string;
  readonly onChange: (value: number) => void;
}) {
  return (
    <label className="measurementControl">
      <span>{label}</span>
      <input type="range" value={value} min={min} max={max} step={step} onChange={(event) => onChange(Number(event.target.value))} />
      <output>{value.toFixed(step < 1 ? 2 : 0)} {suffix}</output>
    </label>
  );
}
