import { describe, expect, it } from 'vitest';
import type { ParsedMetricRow } from './metric-import.parser';
import { validateMetricRows, type CatalogueEntry } from './metric-import.validate';

const catalogue = new Map<string, CatalogueEntry>([
  ['water_reliability', { id: 'metric-1', isActive: true }],
  ['refuse_removal', { id: 'metric-2', isActive: true }],
  ['retired_metric', { id: 'metric-3', isActive: false }],
]);

/** One row, numbered from 2 the way the sheet does. */
function row(cells: ParsedMetricRow['cells'], rowNumber = 2): ParsedMetricRow {
  return { rowNumber, cells };
}

describe('validateMetricRows', () => {
  it('keeps a complete row and fills in the defaults', () => {
    const { values, issues } = validateMetricRows(
      [row({ metric_code: 'water_reliability', raw_value: '98.4', score: '7.5' })],
      catalogue,
    );

    expect(issues).toEqual([]);
    expect(values).toEqual([
      {
        rowNumber: 2,
        metricCode: 'water_reliability',
        metricDefinitionId: 'metric-1',
        rawValue: '98.4',
        score: '7.5',
        dataStatus: 'reported',
        basis: 'actual',
        evidenceText: null,
        interpretation: null,
        sourceReference: null,
      },
    ]);
  });

  it('matches a metric code whatever case it is written in', () => {
    const { values } = validateMetricRows(
      [row({ metric_code: 'Water_Reliability', score: '7.5' })],
      catalogue,
    );

    expect(values[0].metricDefinitionId).toBe('metric-1');
  });

  it('rejects a code the catalogue does not have', () => {
    const { values, issues } = validateMetricRows(
      [row({ metric_code: 'invented_metric', score: '7' })],
      catalogue,
    );

    expect(values).toEqual([]);
    expect(issues[0]).toMatchObject({
      severity: 'error',
      errorCode: 'UNKNOWN_METRIC',
      rowNumber: 2,
      columnName: 'metric_code',
    });
  });

  it('rejects a retired metric, and says so rather than calling it unknown', () => {
    const { issues } = validateMetricRows(
      [row({ metric_code: 'retired_metric', score: '7' })],
      catalogue,
    );

    expect(issues[0].errorCode).toBe('INACTIVE_METRIC');
  });

  it('rejects the second reading of the same metric and names the first row', () => {
    const { values, issues } = validateMetricRows(
      [
        row({ metric_code: 'water_reliability', score: '7' }, 2),
        row({ metric_code: 'water_reliability', score: '8' }, 9),
      ],
      catalogue,
    );

    expect(values).toHaveLength(1);
    expect(issues[0]).toMatchObject({ errorCode: 'DUPLICATE_METRIC', rowNumber: 9 });
    expect(issues[0].message).toContain('row 2');
  });

  it('refuses a comma rather than guessing whether it separates thousands', () => {
    const { issues } = validateMetricRows(
      [row({ metric_code: 'water_reliability', raw_value: '1,234' })],
      catalogue,
    );

    expect(issues[0].errorCode).toBe('INVALID_NUMBER');
    expect(issues[0].message).toContain('dot');
  });

  it('accepts digits grouped with spaces, which is how sheets print them', () => {
    const { values } = validateMetricRows(
      [row({ metric_code: 'water_reliability', raw_value: '148 331' })],
      catalogue,
    );

    expect(values[0].rawValue).toBe('148331');
  });

  it('rejects a raw value too large for the column', () => {
    const { issues } = validateMetricRows(
      [row({ metric_code: 'water_reliability', raw_value: '100000000000000' })],
      catalogue,
    );

    expect(issues[0].errorCode).toBe('NUMBER_TOO_LARGE');
  });

  it('rejects a score outside 0 to 10', () => {
    const { issues } = validateMetricRows(
      [row({ metric_code: 'water_reliability', score: '68' })],
      catalogue,
    );

    expect(issues[0].errorCode).toBe('SCORE_OUT_OF_RANGE');
  });

  it('names the sheet and the metric on every complaint', () => {
    const { issues } = validateMetricRows(
      [row({ metric_code: 'Water_Reliability', score: '68' }, 7)],
      catalogue,
      'Readings',
    );

    expect(issues[0]).toMatchObject({
      sheetName: 'Readings',
      rowNumber: 7,
      columnName: 'score',
      metricName: 'Water_Reliability',
    });
  });

  it('takes a formula result that overshoots 10 by a float wobble', () => {
    // What a computed workbook hands over when the sheet shows 10. The column
    // rounds it to 10.00, so the range test has to see the same thing.
    const { values, issues } = validateMetricRows(
      [row({ metric_code: 'water_reliability', score: '10.000000000000002' })],
      catalogue,
    );

    expect(issues).toEqual([]);
    expect(values[0].score).toBe('10.000000000000002');
  });

  it('still rejects a score that rounds past 10', () => {
    const { issues } = validateMetricRows(
      [row({ metric_code: 'water_reliability', score: '10.006' })],
      catalogue,
    );

    expect(issues[0].errorCode).toBe('SCORE_OUT_OF_RANGE');
  });

  it('rejects a data status or basis the column will not take', () => {
    const { issues } = validateMetricRows(
      [
        row(
          { metric_code: 'water_reliability', score: '7', data_status: 'guessed' },
          2,
        ),
        row({ metric_code: 'refuse_removal', score: '7', basis: 'vibes' }, 3),
      ],
      catalogue,
    );

    expect(issues.map((issue) => issue.errorCode)).toEqual([
      'INVALID_DATA_STATUS',
      'INVALID_BASIS',
    ]);
  });

  it('rejects a reported row carrying no reading at all', () => {
    const { issues } = validateMetricRows(
      [row({ metric_code: 'water_reliability' })],
      catalogue,
    );

    expect(issues[0].errorCode).toBe('NO_READING');
  });

  it('accepts a gap when it is declared as one', () => {
    const { values, issues } = validateMetricRows(
      [row({ metric_code: 'water_reliability', data_status: 'not_available' })],
      catalogue,
    );

    expect(issues).toEqual([]);
    expect(values[0]).toMatchObject({
      dataStatus: 'not_available',
      score: null,
      rawValue: null,
    });
  });

  it('carries on past a bad row, so one upload reports every problem', () => {
    const { values, issues } = validateMetricRows(
      [
        row({ metric_code: 'nope', score: '7' }, 2),
        row({ metric_code: 'water_reliability', score: 'seven' }, 3),
        row({ metric_code: 'refuse_removal', score: '6' }, 4),
      ],
      catalogue,
    );

    expect(issues).toHaveLength(2);
    expect(values).toHaveLength(1);
  });
});
