import { describe, expect, it } from 'vitest';
import { spreadsheetFileProblem } from './spreadsheet-file';

/** A File of the given size, without allocating it when it is large. */
function fileOf(name: string, size: number): File {
  const file = new File(['x'], name);
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('spreadsheetFileProblem', () => {
  it('accepts each spreadsheet type, whatever the case of its extension', () => {
    expect(spreadsheetFileProblem(fileOf('readings.xlsx', 1024))).toBeNull();
    expect(spreadsheetFileProblem(fileOf('Dashboard.XLSM', 1024))).toBeNull();
    expect(spreadsheetFileProblem(fileOf('readings.csv', 1024))).toBeNull();
  });

  it('refuses a type the import cannot read', () => {
    expect(spreadsheetFileProblem(fileOf('report.pdf', 1024))).toMatch(/\.xlsx/);
    expect(spreadsheetFileProblem(fileOf('old.xls', 1024))).toMatch(/\.xlsx/);
  });

  it('refuses an empty file', () => {
    expect(spreadsheetFileProblem(fileOf('readings.csv', 0))).toMatch(/empty/);
  });

  it('allows exactly 5MB and refuses a byte more', () => {
    const limit = 5 * 1024 * 1024;

    expect(spreadsheetFileProblem(fileOf('readings.xlsx', limit))).toBeNull();
    expect(spreadsheetFileProblem(fileOf('readings.xlsx', limit + 1))).toMatch(/5MB/);
  });
});
