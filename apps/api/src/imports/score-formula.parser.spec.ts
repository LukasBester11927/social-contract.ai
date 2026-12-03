import { describe, expect, it } from 'vitest';
import { metricScoreFrom } from '../municipalities/sci-formulas';
import { parseScoreFormula } from './score-formula.parser';

// Every formula below is copied from the prototype workbook, one per shape it
// uses. If the client's file changes shape, this is where it shows.

const PERFORMANCE_REPORTING =
  'IF(C13>=98,10,IF(C13>=95,9,IF(C13>=90,8,IF(C13>=85,7,IF(C13>=80,6,IF(C13>=70,5,IF(C13>=60,4,IF(C13>=50,3,IF(C13>=40,2,IF(C13>=25,1,0))))))))))';

const REPEAT_FINDINGS =
  'IF(C16<=0,10,IF(C16<=10,9,IF(C16<=20,8,IF(C16<=30,7,IF(C16<=40,6,IF(C16<=50,5,IF(C16<=60,4,IF(C16<=70,3,IF(C16<=80,2,IF(C16<=90,1,0))))))))))';

const COMPLIANCE_FINDINGS =
  'IF(C14=0,10,IF(C14=1,8,IF(C14=2,7,IF(C14=3,6,IF(C14=4,5,IF(C14=5,4,IF(C14<=7,3,IF(C14<=10,2,1))))))))';

const AFS_QUALITY = 'IF(OR(C12<0,C12>10),"",C12)';

const AUDIT_OPINION =
  'IF(C10="Clean - sustained",10,IF(C10="Clean - first year",9,IF(C10="Unqualified - limited non-material findings",8,IF(C10="Unqualified - material findings, clear progress",7,IF(C10="Unqualified - material findings, mixed progress",6,IF(C10="Qualified - narrow, improving",5,IF(C10="Qualified - material contained",4,IF(C10="Qualified - broad/repeat/deteriorating",3,IF(C10="Adverse",2,IF(C10="Disclaimer - credible recovery",1,IF(C10="Disclaimer - persistent/no credible recovery",0,0)))))))))))';

describe('parseScoreFormula', () => {
  it('reads a descending >= ladder and scores it as the sheet does', () => {
    const rule = parseScoreFormula(PERFORMANCE_REPORTING, 'C13');

    expect(rule).toMatchObject({ kind: 'ladder', otherwise: 0 });
    expect(rule && metricScoreFrom(rule, 88, null)).toBe(7);
    expect(rule && metricScoreFrom(rule, 98, null)).toBe(10);
    expect(rule && metricScoreFrom(rule, 24.9, null)).toBe(0);
  });

  it('reads an ascending <= ladder', () => {
    const rule = parseScoreFormula(REPEAT_FINDINGS, 'C16');

    expect(rule && metricScoreFrom(rule, 28, null)).toBe(7);
    expect(rule && metricScoreFrom(rule, 0, null)).toBe(10);
    expect(rule && metricScoreFrom(rule, 95, null)).toBe(0);
  });

  it('reads exact steps that give way to <= steps', () => {
    const rule = parseScoreFormula(COMPLIANCE_FINDINGS, 'C14');

    expect(rule && metricScoreFrom(rule, 3, null)).toBe(6);
    expect(rule && metricScoreFrom(rule, 7, null)).toBe(3);
    expect(rule && metricScoreFrom(rule, 40, null)).toBe(1);
  });

  it('reads the pass-through range and leaves anything outside it unscored', () => {
    const rule = parseScoreFormula(AFS_QUALITY, 'C12');

    expect(rule).toEqual({ kind: 'range', min: 0, max: 10 });
    expect(rule && metricScoreFrom(rule, 8, null)).toBe(8);
    expect(rule && metricScoreFrom(rule, 11, null)).toBeNull();
  });

  it('reads a phrase list, commas inside the phrases and all', () => {
    const rule = parseScoreFormula(AUDIT_OPINION, 'C10');

    expect(rule?.kind).toBe('phrases');
    expect(
      rule &&
        metricScoreFrom(rule, null, 'Unqualified - material findings, clear progress'),
    ).toBe(7);
    // Excel's = on text ignores case.
    expect(rule && metricScoreFrom(rule, null, 'ADVERSE')).toBe(2);
  });

  it('does not score a missing reading, where Excel would read a blank as 0', () => {
    const rule = parseScoreFormula(REPEAT_FINDINGS, 'C16');

    // Excel: a blank C16 is <= 0, so a perfect 10 for a row nobody filled in.
    expect(rule && metricScoreFrom(rule, null, null)).toBeNull();
  });

  it('accepts a leading = and absolute references', () => {
    expect(parseScoreFormula('=IF(OR($C$12<0,$C$12>10),"",$C$12)', 'C12')).toEqual({
      kind: 'range',
      min: 0,
      max: 10,
    });
  });

  it('refuses a formula that scores some other cell than the raw value', () => {
    expect(parseScoreFormula(PERFORMANCE_REPORTING, 'D13')).toBeNull();
  });

  it('refuses anything outside the three shapes', () => {
    expect(parseScoreFormula("VLOOKUP(C10,'10 Addendum'!A:B,2)", 'C10')).toBeNull();
    expect(parseScoreFormula('C10/10', 'C10')).toBeNull();
    expect(parseScoreFormula('IF(C10>=5,C10*2,0)', 'C10')).toBeNull();
    expect(parseScoreFormula('IF(C10>=5,10,IF(C10="x",2,0))', 'C10')).toBeNull();
    expect(parseScoreFormula('IF(C10>=5,10', 'C10')).toBeNull();
    expect(parseScoreFormula('', 'C10')).toBeNull();
  });
});
