import { Workbook } from 'exceljs';

/**
 * A workbook shaped like the client's SCI municipal dashboard, for the specs
 * that upload one.
 *
 * Its own module rather than a helper inside one spec, because two suites
 * upload this shape: the importer's own tests, and the route that creates a
 * municipality with an optional spreadsheet in the same request. A second
 * builder is how one of them comes to test a layout the reader no longer
 * accepts.
 *
 * Excluded from the app build in `tsconfig.app.json`, exactly as
 * `test-server.ts` is: nothing that ships imports it.
 */

/** The reporting period every metric row in a built workbook reports against. */
export const SCI_FIXTURE_YEAR = '2025/26';

/** The metric table's header, in the order the client's file writes it. */
export const SCI_FIXTURE_HEADER = [
  'Metric',
  'CoGTA',
  'Raw Value',
  'Unit',
  'Score /10',
  'Assessment',
  'Score Note Specification',
  'Metric Weight within Pillar',
  'Effective SCI Weight',
  'Primary Data Source(s)',
  'Data Status',
  'Reporting Period',
  'Evidence Reference',
  'Methodology Version',
  'Weight Rationale',
];

/** A merged banner row: every cell repeats the text. */
const banner = (text: string) =>
  Array.from({ length: SCI_FIXTURE_HEADER.length }, () => text);

export interface MetricRow {
  name: string;
  raw: string | number;
  unit: string;
  /** What Excel would have cached in Score /10. The importer only compares it. */
  score: number;
  /**
   * The Score /10 formula, with `{C}` standing for this row's raw value cell.
   * Defaults to one that gives {@link score} for {@link raw} and nothing else,
   * which is all most tests need; a test that edits a raw value and expects
   * the score to move gives a real ladder here instead.
   */
  formula?: string;
  assessment?: string;
  weight?: number;
  cogta?: boolean;
  status?: string;
}

/**
 * The formula written into a row's Score /10 cell.
 *
 * @returns Null for a row with no raw value, whose score cell is left as a
 *   plain number the way the client's file leaves a gap.
 */
function scoreFormula(row: MetricRow, rawCell: string): string | null {
  if (row.formula) {
    return row.formula.replace(/\{C\}/g, rawCell);
  }

  if (row.raw === '') {
    return null;
  }

  return typeof row.raw === 'number'
    ? `IF(${rawCell}>=${row.raw},${row.score},0)`
    : `IF(${rawCell}="${row.raw}",${row.score},0)`;
}

function metricRow(row: MetricRow): (string | number)[] {
  return [
    row.name,
    row.cogta ? 'star' : '',
    row.raw,
    row.unit,
    row.score,
    row.assessment ?? 'Strong',
    '',
    row.weight ?? 0.5,
    (row.weight ?? 0.5) * 0.12,
    'Auditor-General MFMA 2024-25',
    row.status ?? 'AVAILABLE',
    SCI_FIXTURE_YEAR,
    'FICT-2-10',
    'SCI Municipal Methodology v1.0',
    'Highest-value assurance signal',
  ];
}

export interface PillarSheet {
  tab: string;
  title: string;
  weight: number;
  score: number;
  completeness?: number;
  metrics: MetricRow[];
}

/**
 * Build a workbook shaped like the client's SCI dashboard.
 *
 * @param lastUpdate Written into the profile block as a date cell, the way
 *   Excel stores one. Left out, the block has no "Last update" row at all.
 */
export async function buildSciWorkbook(
  sheets: PillarSheet[],
  { lastUpdate }: { lastUpdate?: Date } = {},
): Promise<Buffer> {
  const source = new Workbook();

  const summary = source.addWorksheet('1 Dashboard');
  [
    ['September 2026 - Municipality X'],
    [],
    [],
    ['MUNICIPAL PROFILE', 'MUNICIPAL PROFILE'],
    ['Municipality', 'Municipality X'],
    ['Population', 485000],
    ['Municipal GDP', 'R 42.0 billion'],
    ['Core Economic Sectors', 'Agriculture, Finance'],
    ['Website', 'https://example.test/'],
    ...(lastUpdate ? [['Last Update', lastUpdate]] : []),
  ].forEach((row) => summary.addRow(row));

  for (const sheet of sheets) {
    const worksheet = source.addWorksheet(sheet.tab);
    [
      [sheet.title],
      ['Pillar Weight', sheet.weight],
      [],
      banner('PILLAR SUMMARY'),
      ['Pillar Score /10', sheet.score],
      ['Weighted Contribution /100', sheet.score * sheet.weight * 10],
      ['Data Completeness', sheet.completeness ?? 1],
      [],
      SCI_FIXTURE_HEADER,
    ].forEach((row) => worksheet.addRow(row));

    // One at a time, so each formula can name the row it lands on.
    for (const metric of sheet.metrics) {
      const row = worksheet.addRow(metricRow(metric));
      const formula = scoreFormula(metric, `C${row.number}`);

      if (formula) {
        row.getCell(5).value = { formula, result: metric.score };
      }
    }

    [
      banner('A. Right of Reply'),
      banner('The municipality disputes one finding.'),
      [],
      banner('B. Key Takeaways'),
      banner('Collection is improving.'),
    ].forEach((row) => worksheet.addRow(row));
  }

  return Buffer.from(await source.xlsx.writeBuffer());
}

/** The two-pillar workbook most of these tests upload. */
export const TWO_PILLARS: PillarSheet[] = [
  {
    tab: '2 Audit Outcomes',
    title: 'Audit Outcomes',
    weight: 0.6,
    score: 8,
    metrics: [
      {
        name: 'Audit opinion',
        raw: 'Unqualified - limited non-material findings',
        unit: 'enum',
        score: 8,
      },
      {
        name: 'Repeat audit findings',
        raw: 18,
        unit: '%',
        score: 8,
        cogta: true,
        // The prototype's own ladder, so a corrected raw value moves the score.
        formula:
          'IF({C}<=0,10,IF({C}<=10,9,IF({C}<=20,8,IF({C}<=30,7,IF({C}<=40,6,IF({C}<=50,5,IF({C}<=60,4,IF({C}<=70,3,IF({C}<=80,2,IF({C}<=90,1,0))))))))))',
      },
    ],
  },
  {
    tab: '3 Procurement & SCM',
    title: 'Procurement & Supply Chain Management',
    weight: 0.4,
    score: 6,
    completeness: 0.75,
    metrics: [
      {
        name: 'Irregular expenditure',
        raw: 1.4,
        unit: '% total expenditure',
        score: 6,
      },
    ],
  },
];
