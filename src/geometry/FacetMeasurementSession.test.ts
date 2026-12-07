import { describe, expect, it } from 'vitest';
import { constrainMeasurementPoint, parseManualFacetLengthMm } from './FacetMeasurementSession';

describe('FacetMeasurementSession', () => {
  it('reads manually entered millimeters with either decimal separator', () => {
    expect(parseManualFacetLengthMm(' 25,5 ')).toBe(25.5);
    expect(parseManualFacetLengthMm('25.5')).toBe(25.5);
    expect(parseManualFacetLengthMm('.125')).toBe(0.125);
  });

  it('rejects empty, zero, negative, non-finite and ambiguous manual sizes', () => {
    for (const input of [undefined, '', ' ', '0', '-2', 'NaN', 'Infinity', '0x10', '12mm', '1,234.5', '9'.repeat(400)]) {
      expect(parseManualFacetLengthMm(input), input).toBeUndefined();
    }
  });

  it('constrains a mostly horizontal measurement to the horizontal axis', () => {
    expect(constrainMeasurementPoint({ x: 10, y: 20 }, { x: 90, y: 35 })).toEqual({ x: 90, y: 20 });
  });

  it('constrains a mostly vertical measurement to the vertical axis', () => {
    expect(constrainMeasurementPoint({ x: 10, y: 20 }, { x: 22, y: 90 })).toEqual({ x: 10, y: 90 });
  });
});
