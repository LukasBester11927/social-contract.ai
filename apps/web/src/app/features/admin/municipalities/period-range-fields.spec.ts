import { describe, expect, it } from 'vitest';
import { periodRangeGroup } from './period-range-fields';

describe('periodRangeGroup', () => {
  it('needs both dates where an upload is the point of the form', () => {
    const group = periodRangeGroup(true);

    expect(group.controls.start.hasError('required')).toBe(true);
    expect(group.controls.end.hasError('required')).toBe(true);
  });

  it('refuses an end date that is not after the start', () => {
    const group = periodRangeGroup(true, { start: '2025-07-01', end: '2025-07-01' });

    expect(group.hasError('endBeforeStart')).toBe(true);

    group.controls.end.setValue('2026-06-30');
    expect(group.valid).toBe(true);
  });

  it('lets the create form leave both empty, but not one', () => {
    const group = periodRangeGroup(false);
    expect(group.valid).toBe(true);

    group.controls.start.setValue('2025-07-01');
    expect(group.hasError('incompleteRange')).toBe(true);

    group.controls.end.setValue('2026-06-30');
    expect(group.valid).toBe(true);
  });
});
