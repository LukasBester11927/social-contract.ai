import { Workbook } from 'exceljs';
import { describe, expect, it } from 'vitest';
import { HttpError } from '../errors/http-error';
import {
  assertImportableContent,
  assertImportableExtension,
  parseMetricFile,
} from './metric-import.parser';
import { openWorkbook } from './sci-workbook.parser';

/**
 * Pick a reader by filename and run it, which is what the service does.
 *
 * The reader itself now takes an already-opened workbook, because the service
 * has to look inside a file to tell a flat sheet from an SCI workbook. These
 * tests are about the flat format end to end, so they go through the same two
 * steps in the same order rather than reaching past one of them.
 */
async function read(file: Buffer, filename: string) {
  return assertImportableExtension(filename) === '.csv'
    ? parseMetricFile(file)
    : parseMetricFile(await openWorkbook(file));
}

/** Build an xlsx in memory from a grid, so the test reads like the sheet does. */
async function xlsx(grid: (string | number | null)[][]): Promise<Buffer> {
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet('Metrics');
  grid.forEach((row) => sheet.addRow(row));
  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}

const csv = (text: string) => Buffer.from(text, 'utf8');

describe('parseMetricFile', () => {
  it('reads a CSV into rows keyed by column', async () => {
    const file = csv(
      'metric_code,raw_value,score\nwater_reliability,98.4,7.5\nrefuse_removal,87.4,6\n',
    );

    const { rows, issues } = await read(file, 'readings.csv');

    expect(issues).toEqual([]);
    expect(rows).toEqual([
      {
        rowNumber: 2,
        cells: { metric_code: 'water_reliability', raw_value: '98.4', score: '7.5' },
      },
      {
        rowNumber: 3,
        cells: { metric_code: 'refuse_removal', raw_value: '87.4', score: '6' },
      },
    ]);
  });

  it('accepts the header spellings the client workbooks actually use', async () => {
    const file = csv('Code, Value ,Data Status\nwater_reliability,98.4,reported\n');

    const { rows } = await read(file, 'readings.csv');

    expect(rows[0].cells).toEqual({
      metric_code: 'water_reliability',
      raw_value: '98.4',
      data_status: 'reported',
    });
  });

  it('survives a byte order mark and quoted commas', async () => {
    const file = csv(
      '﻿metric_code,evidence\nwater_reliability,"Down 3%, per the AG report"\n',
    );

    const { rows } = await read(file, 'readings.csv');

    expect(rows[0].cells.metric_code).toBe('water_reliability');
    expect(rows[0].cells.evidence_text).toBe('Down 3%, per the AG report');
  });

  it('warns about a column it does not read, and keeps the rest', async () => {
    const file = csv('metric_code,score,analyst_initials\nwater_reliability,7.5,TB\n');

    const { rows, issues } = await read(file, 'readings.csv');

    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({
      severity: 'warning',
      errorCode: 'UNKNOWN_COLUMN',
      rowNumber: 1,
    });
    expect(rows[0].cells).toEqual({ metric_code: 'water_reliability', score: '7.5' });
  });

  it('skips blank lines rather than calling them rejected rows', async () => {
    const file = csv(
      'metric_code,score\nwater_reliability,7.5\n,\n\nrefuse_removal,6\n',
    );

    const { rows } = await read(file, 'readings.csv');

    expect(rows.map((row) => row.cells.metric_code)).toEqual([
      'water_reliability',
      'refuse_removal',
    ]);
  });

  it('reads an xlsx, including numbers and formula results', async () => {
    const workbook = new Workbook();
    const sheet = workbook.addWorksheet('Metrics');
    sheet.addRow(['metric_code', 'raw_value', 'score']);
    sheet.addRow(['water_reliability', 98.4, 7.5]);
    sheet.getCell('B3').value = { formula: 'B2/2', result: 49.2 };
    sheet.getCell('A3').value = 'refuse_removal';
    const file = Buffer.from(await workbook.xlsx.writeBuffer());

    const { rows } = await read(file, 'readings.xlsx');

    expect(rows[0].cells).toEqual({
      metric_code: 'water_reliability',
      raw_value: '98.4',
      score: '7.5',
    });
    expect(rows[1].cells.raw_value).toBe('49.2');
  });

  it('numbers xlsx rows the way the sheet does, blank leading rows included', async () => {
    const file = await xlsx([[], ['metric_code', 'score'], ['water_reliability', 7.5]]);

    const { rows } = await read(file, 'readings.xlsx');

    expect(rows[0].rowNumber).toBe(3);
  });

  it('refuses a file that is not a spreadsheet', async () => {
    await expect(read(csv('anything'), 'notes.txt')).rejects.toThrow(/\.xlsx or \.csv/);
  });

  it('refuses a header with no metric_code column', async () => {
    const file = csv('name,score\nWater reliability,7.5\n');

    await expect(read(file, 'readings.csv')).rejects.toThrow(/metric_code/);
  });

  it('refuses a header with nothing under it', async () => {
    await expect(read(csv('metric_code,score\n'), 'readings.csv')).rejects.toThrow(
      /no readings/,
    );
  });

  it('refuses bytes that are not a workbook at all', async () => {
    await expect(read(csv('not a zip'), 'readings.xlsx')).rejects.toThrow(
      /could not be opened/,
    );
  });

  it('reports its refusals as 400s, not 500s', async () => {
    const error = await read(csv('x'), 'notes.txt').catch((raised) => raised);

    expect(error).toBeInstanceOf(HttpError);
    expect((error as HttpError).status).toBe(400);
  });
});

describe('assertImportableContent', () => {
  /**
   * Overwrite the uncompressed size of an archive's first central directory
   * entry, which is how a zip bomb looks to anything that reads the
   * directory: a small file declaring a huge part.
   */
  function declareSize(file: Buffer, size: number): Buffer {
    const copy = Buffer.from(file);
    const at = copy.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    copy.writeUInt32LE(size, at + 24);
    return copy;
  }

  it('lets a real workbook and a real CSV through', async () => {
    const workbook = await xlsx([
      ['metric_code', 'score'],
      ['water_reliability', 7.5],
    ]);

    expect(() => assertImportableContent('.xlsx', workbook)).not.toThrow();
    expect(() =>
      assertImportableContent('.csv', csv('metric_code,score\nwater,7.5\n')),
    ).not.toThrow();
  });

  it('refuses an empty file of either kind', () => {
    expect(() => assertImportableContent('.csv', Buffer.alloc(0))).toThrow(/empty/);
    expect(() => assertImportableContent('.xlsx', Buffer.alloc(0))).toThrow(/empty/);
  });

  it('refuses a PDF renamed to .xlsx', () => {
    expect(() => assertImportableContent('.xlsx', csv('%PDF-1.7 ...'))).toThrow(
      /not an Excel workbook/,
    );
  });

  it('names an old or password protected workbook for what it is', () => {
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0]);

    expect(() => assertImportableContent('.xlsx', ole)).toThrow(/password protected/);
  });

  it('refuses a workbook saved under a .csv name and says how to fix it', async () => {
    const workbook = await xlsx([['metric_code'], ['water_reliability']]);

    expect(() => assertImportableContent('.csv', workbook)).toThrow(
      /Rename it to \.xlsx/,
    );
  });

  it('refuses binary bytes named .csv', () => {
    expect(() =>
      assertImportableContent('.csv', Buffer.from([0x41, 0x00, 0x42])),
    ).toThrow(/not a text file/);
  });

  it('refuses a workbook that expands past the ceiling', async () => {
    const workbook = await xlsx([['metric_code'], ['water_reliability']]);

    expect(() =>
      assertImportableContent('.xlsx', declareSize(workbook, 0x7fffffff)),
    ).toThrow(/expands to more than/);
  });

  it('refuses a zip64 size it cannot find the real value for', async () => {
    const workbook = await xlsx([['metric_code'], ['water_reliability']]);

    expect(() =>
      assertImportableContent('.xlsx', declareSize(workbook, 0xffffffff)),
    ).toThrow(/could not be opened/);
  });

  it('refuses a truncated archive rather than reading past its end', async () => {
    const workbook = await xlsx([['metric_code'], ['water_reliability']]);

    expect(() =>
      assertImportableContent('.xlsx', workbook.subarray(0, workbook.length / 2)),
    ).toThrow(/could not be opened/);
  });
});
