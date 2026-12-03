import { describe, expect, it } from 'vitest';
import type {
  ParsedSciWorkbook,
  SciWorkbookMetric,
  SciWorkbookPillar,
} from './sci-workbook.parser';
import {
  metricCodeFor,
  readGdp,
  unitBucketFor,
  validateSciWorkbook,
  type PillarEntry,
} from './sci-workbook.validate';

const pillars: PillarEntry[] = [
  { id: 'pillar-audit', code: 'audit_outcomes', name: 'Audit Outcomes' },
  { id: 'pillar-scm', code: 'procurement_scm', name: 'Procurement and SCM' },
  {
    id: 'pillar-equity',
    code: 'spatial_equity',
    name: 'Spatial Equity and Social Contract',
  },
];

/** The prototype's performance-reporting ladder, over C10. 88 scores 7. */
const LADDER =
  'IF(C10>=98,10,IF(C10>=95,9,IF(C10>=90,8,IF(C10>=85,7,IF(C10>=80,6,IF(C10>=70,5,IF(C10>=60,4,IF(C10>=50,3,IF(C10>=40,2,IF(C10>=25,1,0))))))))))';

/** A metric whose raw value is already its score, left blank outside 0 to 10. */
const RANGE = 'IF(OR(C10<0,C10>10),"",C10)';

/** One metric row, blank except for what the test cares about. */
function metric(overrides: Partial<SciWorkbookMetric> = {}): SciWorkbookMetric {
  return {
    rowNumber: 10,
    name: 'Audit opinion',
    isCogtaPriority: false,
    rawValue: '88',
    unitLabel: '%',
    score: '7',
    scoreFormula: LADDER,
    rawValueCell: 'C10',
    assessment: 'Moderately Strong',
    scoreNote: '',
    weightWithinPillar: '0.1',
    effectiveWeight: '0.012',
    primarySource: 'Auditor-General MFMA 2024-25',
    dataStatus: 'AVAILABLE',
    reportingPeriod: '2025/26',
    evidenceReference: 'FICT-2-10',
    methodologyVersion: 'SCI Municipal Methodology v1.0',
    weightRationale: 'Signals the state of the books',
    ...overrides,
  };
}

/** One pillar sheet, defaulting to a single well-formed metric. */
function sheet(overrides: Partial<SciWorkbookPillar> = {}): SciWorkbookPillar {
  return {
    sheetName: '2 Audit Outcomes',
    name: 'Audit Outcomes',
    weight: '0.12',
    score: '7.35',
    weightedContribution: '8.82',
    dataCompleteness: '1',
    metrics: [metric()],
    rightOfReply: null,
    keyTakeaways: null,
    ...overrides,
  };
}

function workbook(overrides: Partial<ParsedSciWorkbook> = {}): ParsedSciWorkbook {
  return {
    profile: {
      municipality: 'Municipality X',
      province: 'Gauteng',
      population: '485000',
      municipalGdp: 'R 42.0 billion',
      coreEconomicSectors: 'Agriculture, Finance',
      lastUpdate: '2026-09-01',
      website: 'https://joburg.org.za/',
      ...overrides.profile,
    },
    pillars: overrides.pillars ?? [sheet()],
    issues: overrides.issues ?? [],
  };
}

describe('validateSciWorkbook', () => {
  it('keeps a well-formed sheet and everything on its rows', () => {
    const result = validateSciWorkbook(workbook(), pillars);

    expect(result.issues).toEqual([]);
    expect(result.pillars).toHaveLength(1);
    expect(result.pillars[0]).toMatchObject({
      pillarId: 'pillar-audit',
      pillarCode: 'audit_outcomes',
      // The one metric's 7, not the 7.35 the fixture's sheet prints.
      score: '7.00',
      weight: '0.1200',
      dataCompleteness: '1.0000',
    });
    expect(result.pillars[0].metrics[0]).toMatchObject({
      code: 'audit_outcomes.audit_opinion',
      name: 'Audit opinion',
      unit: 'percent',
      unitLabel: '%',
      rawValue: '88',
      rawValueText: null,
      score: '7.00',
      scoringRule: expect.objectContaining({ kind: 'ladder', otherwise: 0 }),
      assessment: 'Moderately Strong',
      weightWithinPillar: '0.10000000',
      effectiveWeight: '0.01200000',
      evidenceReference: 'FICT-2-10',
      dataStatus: 'reported',
      isCogtaPriority: false,
    });
  });

  it('puts a reading that is a phrase in the text column and not the numeric one', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({
            metrics: [
              metric({
                rawValue: 'Unqualified - limited non-material findings',
                unitLabel: 'enum',
                score: '8',
                scoreFormula:
                  'IF(C10="Clean - sustained",10,IF(C10="Unqualified - limited non-material findings",8,0))',
              }),
            ],
          }),
        ],
      }),
      pillars,
    );

    expect(result.issues).toEqual([]);
    expect(result.pillars[0].metrics[0]).toMatchObject({
      rawValue: null,
      rawValueText: 'Unqualified - limited non-material findings',
      unit: 'status',
      score: '8.00',
    });
  });

  it('derives the overall from the pillars rather than trusting a printed total', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          // 90 and 80 on the ladder: 8 and 6.
          sheet({
            weight: '0.5',
            score: '1',
            metrics: [metric({ rawValue: '90', score: '8' })],
          }),
          sheet({
            sheetName: '3 Procurement & SCM',
            name: 'Procurement & Supply Chain Management',
            weight: '0.5',
            score: '1',
            metrics: [metric({ rawValue: '80', score: '6' })],
          }),
        ],
      }),
      pillars,
    );

    expect(result.issues).toEqual([]);
    expect(result.overallScore).toBe('7.00');
  });

  it('matches a sheet title the register spells differently', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({
            sheetName: '9 Livability & Equity',
            name: 'Livability, Equity & Social Conditions',
          }),
        ],
      }),
      pillars,
    );

    expect(result.issues).toEqual([]);
    expect(result.pillars[0].pillarCode).toBe('spatial_equity');
  });

  it('refuses a sheet whose pillar the register has never heard of', () => {
    const result = validateSciWorkbook(
      workbook({ pillars: [sheet({ name: 'Climate Resilience' })] }),
      pillars,
    );

    expect(result.pillars).toEqual([]);
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: 'error',
        errorCode: 'UNKNOWN_PILLAR',
        rawValue: 'Climate Resilience',
      }),
    ]);
  });

  it('refuses two sheets that resolve to the same pillar', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [sheet(), sheet({ sheetName: '2b Audit Outcomes (revised)' })],
      }),
      pillars,
    );

    expect(result.issues).toContainEqual(
      expect.objectContaining({ errorCode: 'DUPLICATE_PILLAR' }),
    );
  });

  it('falls back to the printed pillar score only when no metric is weighted', () => {
    const unweighted = metric({ weightWithinPillar: '' });
    const result = validateSciWorkbook(
      workbook({ pillars: [sheet({ score: '6.4', metrics: [unweighted] })] }),
      pillars,
    );

    expect(result.issues).toEqual([]);
    expect(result.pillars[0].score).toBe('6.40');
  });

  it('refuses a pillar score that is not a number from 0 to 10', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({ score: '73.5', metrics: [metric({ weightWithinPillar: '' })] }),
        ],
      }),
      pillars,
    );

    expect(result.pillars).toEqual([]);
    expect(result.issues).toEqual([
      expect.objectContaining({ errorCode: 'INVALID_PILLAR_SCORE', rawValue: '73.5' }),
    ]);
  });

  it('refuses weights that add up to more than one', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({ weight: '0.9', score: '9' }),
          sheet({
            sheetName: '3 Procurement & SCM',
            name: 'Procurement and SCM',
            weight: '0.9',
            score: '9',
          }),
        ],
      }),
      pillars,
    );

    expect(result.issues).toContainEqual(
      expect.objectContaining({ errorCode: 'WEIGHTS_OUT_OF_RANGE' }),
    );
  });

  it('refuses the same metric twice, wherever the second copy sits', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [sheet({ metrics: [metric(), metric({ rowNumber: 14 })] })],
      }),
      pillars,
    );

    expect(result.pillars[0].metrics).toHaveLength(1);
    expect(result.issues).toEqual([
      expect.objectContaining({ errorCode: 'DUPLICATE_METRIC', rowNumber: 14 }),
    ]);
  });

  it('lets two pillars each have a metric of the same name', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({ metrics: [metric({ name: 'Consequence management' })] }),
          sheet({
            sheetName: '3 Procurement & SCM',
            name: 'Procurement and SCM',
            metrics: [metric({ name: 'Consequence management' })],
          }),
        ],
      }),
      pillars,
    );

    expect(result.issues).toEqual([]);
    expect(result.pillars.map((pillar) => pillar.metrics[0].code)).toEqual([
      'audit_outcomes.consequence_management',
      'procurement_scm.consequence_management',
    ]);
  });

  it('reads the workbook data statuses, and refuses one it does not know', () => {
    const accepted = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({
            metrics: [metric({ dataStatus: 'NOT AVAILABLE', rawValue: '', score: '' })],
          }),
        ],
      }),
      pillars,
    );

    expect(accepted.issues).toEqual([]);
    expect(accepted.pillars[0].metrics[0].dataStatus).toBe('not_available');

    const refused = validateSciWorkbook(
      workbook({ pillars: [sheet({ metrics: [metric({ dataStatus: 'MAYBE' })] })] }),
      pillars,
    );

    expect(refused.issues).toEqual([
      expect.objectContaining({ errorCode: 'INVALID_DATA_STATUS', rawValue: 'MAYBE' }),
    ]);
  });

  it('refuses a row marked available that states no reading at all', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [sheet({ metrics: [metric({ rawValue: '', score: '' })] })],
      }),
      pillars,
    );

    expect(result.issues).toEqual([
      expect.objectContaining({ errorCode: 'NO_READING' }),
    ]);
  });

  it('derives the score from the raw value, not from what Excel cached', () => {
    // Saved with calculation off: the raw value says 7, the stale cell says 3.
    const result = validateSciWorkbook(
      workbook({ pillars: [sheet({ metrics: [metric({ score: '3' })] })] }),
      pillars,
    );

    expect(result.pillars[0].metrics[0].score).toBe('7.00');
    expect(result.issues).toEqual([
      expect.objectContaining({
        severity: 'warning',
        errorCode: 'SCORE_FORMULA_MISMATCH',
        sheetName: '2 Audit Outcomes',
        metricName: 'Audit opinion',
      }),
    ]);
  });

  it('takes a typed-in score as it stands when the cell has no formula', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [sheet({ metrics: [metric({ scoreFormula: '', score: '3' })] })],
      }),
      pillars,
    );

    expect(result.issues).toEqual([]);
    expect(result.pillars[0].metrics[0]).toMatchObject({
      rawValue: '88',
      score: '3.00',
      scoringRule: null,
      assessment: 'Very Weak',
    });
    // Averaged like any other score, not replaced by the sheet's pillar figure.
    expect(result.pillars[0].score).toBe('3.00');
  });

  it('refuses a typed-in score that is not a number from 0 to 10', () => {
    const notNumber = validateSciWorkbook(
      workbook({
        pillars: [sheet({ metrics: [metric({ scoreFormula: '', score: '-' })] })],
      }),
      pillars,
    );
    const tooHigh = validateSciWorkbook(
      workbook({
        pillars: [sheet({ metrics: [metric({ scoreFormula: '', score: '12' })] })],
      }),
      pillars,
    );

    expect(notNumber.issues).toEqual([
      expect.objectContaining({ errorCode: 'INVALID_NUMBER', rawValue: '-' }),
    ]);
    expect(tooHigh.issues).toEqual([
      expect.objectContaining({ errorCode: 'SCORE_OUT_OF_RANGE', rawValue: '12' }),
    ]);
  });

  it('stores a metric unscored, with a warning, when the cell is empty too', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({
            score: '3.61',
            metrics: [metric({ scoreFormula: '', score: '' })],
          }),
        ],
      }),
      pillars,
    );

    expect(result.issues).toEqual([
      expect.objectContaining({ severity: 'warning', errorCode: 'NO_SCORE_FORMULA' }),
    ]);
    expect(result.pillars[0].metrics[0]).toMatchObject({
      score: null,
      scoringRule: null,
    });
    // Nothing to average, so the pillar falls back to the sheet, completeness
    // and all.
    expect(result.pillars[0]).toMatchObject({
      score: '3.61',
      dataCompleteness: '1.0000',
    });
  });

  it('refuses a score formula it cannot read, quoting it back', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({
            metrics: [metric({ scoreFormula: "VLOOKUP(C10,'10 Addendum'!A:B,2)" })],
          }),
        ],
      }),
      pillars,
    );

    expect(result.issues).toEqual([
      expect.objectContaining({
        errorCode: 'UNREADABLE_SCORE_FORMULA',
        rawValue: "=VLOOKUP(C10,'10 Addendum'!A:B,2)",
      }),
    ]);
  });

  it('ignores the formula on a row marked as a gap', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({
            metrics: [
              metric({
                dataStatus: 'NOT AVAILABLE',
                rawValue: '',
                scoreFormula: 'SUM(C10)',
              }),
            ],
          }),
        ],
      }),
      pillars,
    );

    expect(result.issues).toEqual([]);
    expect(result.pillars[0].metrics[0]).toMatchObject({
      score: null,
      scoringRule: null,
    });
  });

  it('refuses a raw value the range formula leaves unscored', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({ metrics: [metric({ rawValue: '12', scoreFormula: RANGE })] }),
        ],
      }),
      pillars,
    );

    expect(result.issues).toEqual([
      expect.objectContaining({ errorCode: 'RAW_VALUE_NOT_SCORED', rawValue: '12' }),
    ]);
  });

  it('refuses a phrase the formula does not list, naming the ones it does', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({
            metrics: [
              metric({
                rawValue: 'Clean-ish',
                scoreFormula: 'IF(C10="Clean - sustained",10,IF(C10="Adverse",2,0))',
              }),
            ],
          }),
        ],
      }),
      pillars,
    );

    expect(result.issues).toHaveLength(1);
    expect(result.issues[0]).toMatchObject({ errorCode: 'RAW_VALUE_NOT_SCORED' });
    expect(result.issues[0].message).toContain('"Clean - sustained", "Adverse"');
  });

  it('refuses text in a numeric ladder rather than scoring it as Excel would', () => {
    const result = validateSciWorkbook(
      workbook({ pillars: [sheet({ metrics: [metric({ rawValue: 'N/A' })] })] }),
      pillars,
    );

    expect(result.issues).toEqual([
      expect.objectContaining({ errorCode: 'RAW_VALUE_NOT_SCORED', rawValue: 'N/A' }),
    ]);
  });

  it('names the sheet and the metric a refused row belongs to', () => {
    // Every pillar sheet has a row 10, so the row alone does not say where to look.
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet(),
          sheet({
            sheetName: '3 Procurement & SCM',
            name: 'Procurement and SCM',
            metrics: [
              metric({
                name: 'Tender turnaround',
                rawValue: '12',
                scoreFormula: RANGE,
              }),
            ],
          }),
        ],
      }),
      pillars,
    );

    expect(result.issues).toEqual([
      expect.objectContaining({
        errorCode: 'RAW_VALUE_NOT_SCORED',
        sheetName: '3 Procurement & SCM',
        rowNumber: 10,
        columnName: 'Raw Value',
        metricName: 'Tender turnaround',
        rawValue: '12',
      }),
    ]);
  });

  it('names the sheet, not a column, when a whole pillar sheet is refused', () => {
    const result = validateSciWorkbook(
      workbook({ pillars: [sheet({ name: 'Climate Resilience' })] }),
      pillars,
    );

    expect(result.issues[0]).toMatchObject({
      sheetName: '2 Audit Outcomes',
      rowNumber: null,
      metricName: null,
    });
  });

  it('does not warn over a cached score that differs only by float noise', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({
            metrics: [
              metric({
                rawValue: '10',
                score: '10.000000000000002',
                scoreFormula: RANGE,
              }),
            ],
          }),
        ],
      }),
      pillars,
    );

    expect(result.issues).toEqual([]);
    expect(result.pillars[0].metrics[0].score).toBe('10.00');
  });

  it('carries the prose sections onto the pillar row', () => {
    const result = validateSciWorkbook(
      workbook({
        pillars: [
          sheet({
            rightOfReply: 'The municipality disputes the finding.',
            keyTakeaways: 'Collection is improving.',
          }),
        ],
      }),
      pillars,
    );

    expect(result.pillars[0]).toMatchObject({
      keyUpdate: 'The municipality disputes the finding.',
      judgement: 'Collection is improving.',
    });
  });

  it('expands the profile block into what the register stores', () => {
    const result = validateSciWorkbook(workbook(), pillars);

    expect(result.profile).toEqual({
      population: 485000,
      gdpRand: '42000000000.00',
      coreEconomicSectors: 'Agriculture, Finance',
      websiteUrl: 'https://joburg.org.za/',
      reportDate: '2026-09-01',
    });
  });

  it('drops a profile field it cannot read rather than failing the import', () => {
    const result = validateSciWorkbook(
      workbook({
        profile: {
          municipality: null,
          province: null,
          population: 'about half a million',
          municipalGdp: 'sizeable',
          coreEconomicSectors: null,
          lastUpdate: null,
          website: 'joburg.org.za',
        },
      }),
      pillars,
    );

    expect(result.issues).toEqual([]);
    expect(result.profile).toEqual({
      population: null,
      gdpRand: null,
      coreEconomicSectors: null,
      websiteUrl: null,
      reportDate: null,
    });
  });

  it.each(['01/09/2026', 'September 2026', '2026-02-30'])(
    'warns about a last update of %s rather than guessing a date',
    (lastUpdate) => {
      const result = validateSciWorkbook(
        workbook({ profile: { lastUpdate } as ParsedSciWorkbook['profile'] }),
        pillars,
      );

      expect(result.profile.reportDate).toBeNull();
      expect(result.issues).toEqual([
        expect.objectContaining({
          severity: 'warning',
          errorCode: 'UNREADABLE_REPORT_DATE',
          columnName: 'Last update',
        }),
      ]);
    },
  );

  it('carries a parser warning through rather than dropping it', () => {
    const result = validateSciWorkbook(
      workbook({
        issues: [
          {
            severity: 'warning',
            sheetName: 'Notes',
            rowNumber: null,
            columnName: null,
            metricName: null,
            rawValue: null,
            errorCode: 'SHEET_NOT_READ',
            message: 'skipped',
          },
        ],
      }),
      pillars,
    );

    expect(result.issues).toHaveLength(1);
    expect(result.issues[0].errorCode).toBe('SHEET_NOT_READ');
  });
});

describe('metricCodeFor', () => {
  it('slugs a heading, punctuation and all', () => {
    expect(
      metricCodeFor(
        'administrative_capacity',
        'Audit Committee / Municipal Public Accounts Committee functionality',
      ),
    ).toBe(
      'administrative_capacity.audit_committee_municipal_public_accounts_committee_functionality',
    );
  });

  it('keeps a key inside the column it has to fit', () => {
    const code = metricCodeFor('administrative_capacity', 'x'.repeat(400));

    expect(code.length).toBeLessThanOrEqual(160);
  });
});

describe('unitBucketFor', () => {
  it.each([
    ['%', 'percent'],
    ['% total expenditure', 'percent'],
    ['official regulatory %', 'percent'],
    ['enum', 'status'],
    ['count material', 'count'],
    ['count unresolved', 'count'],
    ['ratio', 'ratio'],
    ['x national average', 'ratio'],
    ['months', 'months'],
    ['days', 'days'],
    ['evidence tests met /10', 'index'],
    ['SCI survey mean /10', 'index'],
  ])('reads "%s" as %s', (label, bucket) => {
    expect(unitBucketFor(label)).toBe(bucket);
  });

  it('falls back to score for a unit nobody has written before', () => {
    expect(unitBucketFor('bushels per fortnight')).toBe('score');
  });
});

describe('readGdp', () => {
  it.each([
    ['R 42.0 billion', '42000000000.00'],
    ['R 900 million', '900000000.00'],
    ['42000000000', '42000000000.00'],
  ])('expands "%s"', (text, expected) => {
    expect(readGdp(text)).toBe(expected);
  });

  it('gives up on a cell that is not an amount', () => {
    expect(readGdp('sizeable')).toBeNull();
    expect(readGdp(null)).toBeNull();
  });
});
