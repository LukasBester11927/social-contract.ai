import { Workbook } from 'exceljs';
import { describe, expect, it } from 'vitest';
import { HttpError } from '../errors/http-error';
import {
  countMetricRows,
  isSciWorkbook,
  openWorkbook,
  parseSciWorkbook,
} from './sci-workbook.parser';

/** The metric table's header, in the order the prototype writes it. */
const HEADER = [
  'Metric',
  '★ CoGTA',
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

/** A banner row: merged across the sheet, so every cell repeats the text. */
function banner(text: string): string[] {
  return Array.from({ length: HEADER.length }, () => text);
}

interface SheetOptions {
  title?: string;
  weight?: string | number;
  score?: string | number;
  rows?: (string | number)[][];
  sections?: boolean;
}

/**
 * Build one pillar sheet the way the client's file lays it out.
 *
 * Written as a grid rather than by cell address, so a test that cares about
 * where the table starts can shift it and the reader has to find it again.
 */
function pillarSheet(workbook: Workbook, name: string, options: SheetOptions = {}) {
  const sheet = workbook.addWorksheet(name);
  const rows: (string | number)[][] = [
    [options.title ?? name],
    ['Pillar Weight', options.weight ?? 0.12],
    [],
    banner('PILLAR SUMMARY'),
    ['Pillar Score /10', options.score ?? 7.35],
    ['Weighted Contribution /100', 8.82],
    ['Data Completeness', 1],
    [],
    HEADER,
    ...(options.rows ?? [
      [
        'Audit opinion',
        '',
        'Unqualified - limited non-material findings',
        'enum',
        8,
        'Strong',
        '',
        0.2,
        0.024,
        'Auditor-General MFMA 2024-25',
        'AVAILABLE',
        '2025/26',
        'FICT-2-10',
        'SCI Municipal Methodology v1.0',
        'Signals the state of the books',
      ],
      [
        'Repeat audit findings',
        '★',
        28,
        '%',
        7,
        'Moderately Strong',
        '',
        0.1,
        0.012,
        'Auditor-General MFMA 2024-25',
        'AVAILABLE',
        '2025/26',
        'FICT-2-16',
        'SCI Municipal Methodology v1.0',
        '',
      ],
    ]),
  ];

  if (options.sections !== false) {
    rows.push(
      banner('A. Right of Reply'),
      banner('The municipality has submitted evidence.'),
      banner('The municipality has submitted evidence.'),
      [],
      banner('B. Key Takeaways'),
      banner('Collection is improving.'),
    );
  }

  rows.forEach((row) => sheet.addRow(row));

  return sheet;
}

/** The summary sheet: a profile block and no pillar weight of its own. */
function summarySheet(workbook: Workbook) {
  const sheet = workbook.addWorksheet('1 Dashboard');
  [
    ['September 2026 - Municipality X'],
    [],
    [],
    ['MUNICIPAL PROFILE', 'MUNICIPAL PROFILE'],
    ['Municipality', 'Municipality X'],
    ['Province', 'Gauteng'],
    ['Population', 485000],
    ['Municipal GDP', 'R 42.0 billion'],
    ['Unemployment Rate', 24],
    ['Core Economic Sectors', 'Agriculture, Finance'],
    ['Last Update', '2026-09-01'],
    ['Website', 'https://joburg.org.za/'],
  ].forEach((row) => sheet.addRow(row));

  return sheet;
}

/** Write a workbook out and read it back, which is what an upload does. */
async function roundTrip(workbook: Workbook) {
  return openWorkbook(Buffer.from(await workbook.xlsx.writeBuffer()));
}

describe('parseSciWorkbook', () => {
  it('reads the profile block, the pillar summary and the metric rows', async () => {
    const source = new Workbook();
    summarySheet(source);
    pillarSheet(source, '2 Audit Outcomes', { title: 'Audit Outcomes' });

    const parsed = parseSciWorkbook(await roundTrip(source));

    expect(parsed.profile).toEqual({
      municipality: 'Municipality X',
      province: 'Gauteng',
      population: '485000',
      municipalGdp: 'R 42.0 billion',
      coreEconomicSectors: 'Agriculture, Finance',
      lastUpdate: '2026-09-01',
      website: 'https://joburg.org.za/',
    });

    expect(parsed.pillars).toHaveLength(1);
    expect(parsed.pillars[0]).toMatchObject({
      sheetName: '2 Audit Outcomes',
      name: 'Audit Outcomes',
      weight: '0.12',
      score: '7.35',
      weightedContribution: '8.82',
      dataCompleteness: '1',
    });
    expect(countMetricRows(parsed)).toBe(2);
  });

  it('keeps a raw value that is a phrase as written', async () => {
    const source = new Workbook();
    pillarSheet(source, '2 Audit Outcomes');

    const [first] = parseSciWorkbook(await roundTrip(source)).pillars[0].metrics;

    expect(first).toMatchObject({
      name: 'Audit opinion',
      rawValue: 'Unqualified - limited non-material findings',
      unitLabel: 'enum',
      score: '8',
      assessment: 'Strong',
      dataStatus: 'AVAILABLE',
      evidenceReference: 'FICT-2-10',
      isCogtaPriority: false,
    });
  });

  it('reads the star column as a flag whatever mark is in it', async () => {
    const source = new Workbook();
    pillarSheet(source, '2 Audit Outcomes');

    const metrics = parseSciWorkbook(await roundTrip(source)).pillars[0].metrics;

    expect(metrics[1].isCogtaPriority).toBe(true);
  });

  it('numbers metric rows as the sheet does, so a complaint can be located', async () => {
    const source = new Workbook();
    pillarSheet(source, '2 Audit Outcomes');

    const metrics = parseSciWorkbook(await roundTrip(source)).pillars[0].metrics;

    expect(metrics.map((metric) => metric.rowNumber)).toEqual([10, 11]);
  });

  it('finds the metric table wherever it sits on the sheet', async () => {
    const source = new Workbook();
    const sheet = source.addWorksheet('2 Audit Outcomes');
    // Four extra rows of front matter above everything, which is what a new
    // revision of the client's template does every time.
    [[], [], [], [], ['Audit Outcomes'], ['Pillar Weight', 0.12]].forEach((row) =>
      sheet.addRow(row),
    );
    [['Pillar Score /10', 6.4], [], HEADER, ['Water losses', '', 28, '%', 6]].forEach(
      (row) => sheet.addRow(row),
    );

    const parsed = parseSciWorkbook(await roundTrip(source));

    expect(parsed.pillars[0].score).toBe('6.4');
    expect(parsed.pillars[0].metrics[0]).toMatchObject({
      name: 'Water losses',
      rawValue: '28',
      score: '6',
    });
  });

  it('reads columns by their heading, not by their position', async () => {
    const source = new Workbook();
    const sheet = source.addWorksheet('2 Audit Outcomes');
    [
      ['Audit Outcomes'],
      ['Pillar Weight', 0.12],
      ['Pillar Score /10', 7],
      [],
      ['Metric', 'Score /10', 'Raw Value', 'Unit'],
      ['Water losses', 6, 28, '%'],
    ].forEach((row) => sheet.addRow(row));

    const [metric] = parseSciWorkbook(await roundTrip(source)).pillars[0].metrics;

    expect(metric).toMatchObject({ name: 'Water losses', score: '6', rawValue: '28' });
  });

  it('stops the metric table at the first banner, not at the end of the sheet', async () => {
    const source = new Workbook();
    pillarSheet(source, '2 Audit Outcomes');

    const parsed = parseSciWorkbook(await roundTrip(source));

    expect(parsed.pillars[0].metrics.map((metric) => metric.name)).toEqual([
      'Audit opinion',
      'Repeat audit findings',
    ]);
  });

  it('joins a merged prose section into one paragraph, without repeating it', async () => {
    const source = new Workbook();
    pillarSheet(source, '2 Audit Outcomes');

    const parsed = parseSciWorkbook(await roundTrip(source));

    expect(parsed.pillars[0].rightOfReply).toBe(
      'The municipality has submitted evidence.',
    );
    expect(parsed.pillars[0].keyTakeaways).toBe('Collection is improving.');
  });

  it('reads every pillar sheet, and the summary sheet as neither', async () => {
    const source = new Workbook();
    summarySheet(source);
    pillarSheet(source, '2 Audit Outcomes');
    pillarSheet(source, '3 Procurement & SCM');
    pillarSheet(source, '4 Financial Management');

    const parsed = parseSciWorkbook(await roundTrip(source));

    expect(parsed.pillars.map((pillar) => pillar.sheetName)).toEqual([
      '2 Audit Outcomes',
      '3 Procurement & SCM',
      '4 Financial Management',
    ]);
  });

  it('warns about a sheet that states a weight but holds no table', async () => {
    const source = new Workbook();
    pillarSheet(source, '2 Audit Outcomes');
    const stray = source.addWorksheet('Notes');
    [['Working notes'], ['Pillar Weight', 0.12]].forEach((row) => stray.addRow(row));

    const parsed = parseSciWorkbook(await roundTrip(source));

    expect(parsed.pillars).toHaveLength(1);
    expect(parsed.issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        errorCode: 'SHEET_NOT_READ',
        sheetName: 'Notes',
      }),
    ]);
  });

  it('reads a formula whose cache is an error as an empty cell', async () => {
    const source = new Workbook();
    const sheet = source.addWorksheet('2 Audit Outcomes');
    [
      ['Audit Outcomes'],
      ['Pillar Weight', 0.12],
      ['Pillar Score /10', 7],
      [],
      ['Metric', 'Raw Value', 'Score /10', 'Score Note Specification'],
      ['Water losses', 28, 6],
    ].forEach((row) => sheet.addRow(row));
    // The prototype ships exactly this: a lookup into a sheet that is no
    // longer in the file, cached as the text Excel last showed.
    sheet.getCell('D6').value = {
      formula: "INDEX('10 Addendum'!A1:A2,1)",
      result: '#REF!',
    };

    const [metric] = parseSciWorkbook(await roundTrip(source)).pillars[0].metrics;

    expect(metric.scoreNote).toBe('');
  });

  it('refuses a workbook with no pillar sheet in it', async () => {
    const source = new Workbook();
    summarySheet(source);

    const workbook = await roundTrip(source);

    expect(() => parseSciWorkbook(workbook)).toThrow(/no pillar sheets/);
  });

  it('reports its refusals as 400s, not 500s', async () => {
    const error = await openWorkbook(Buffer.from('not a zip')).catch(
      (raised) => raised,
    );

    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).status).toBe(400);
  });
});

describe('isSciWorkbook', () => {
  it('recognises a file with a pillar sheet', async () => {
    const source = new Workbook();
    summarySheet(source);
    pillarSheet(source, '2 Audit Outcomes');

    expect(isSciWorkbook(await roundTrip(source))).toBe(true);
  });

  it('leaves a flat sheet of readings to the other reader', async () => {
    const source = new Workbook();
    const sheet = source.addWorksheet('Metrics');
    sheet.addRow(['metric_code', 'raw_value', 'score']);
    sheet.addRow(['water_reliability', 98.4, 7.5]);

    expect(isSciWorkbook(await roundTrip(source))).toBe(false);
  });
});
