import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { DataTable } from './data-table';
import {
  pillCell,
  textCell,
  trendCell,
  type DataTableColumn,
} from './data-table-column';

interface Row {
  readonly code: string;
  readonly name: string;
  readonly town: string | null;
  readonly rank: number | null;
  readonly change: number | null;
}

const COLUMNS: readonly DataTableColumn<Row>[] = [
  {
    key: 'rank',
    header: 'Rank',
    cell: (row) => pillCell(row.rank ? `#${row.rank}` : null),
  },
  { key: 'name', header: 'Municipality', cell: (row) => textCell(row.name, 'strong') },
  { key: 'town', header: 'Seat Town', cell: (row) => textCell(row.town, 'muted') },
  {
    key: 'trend',
    header: 'Trend',
    cell: (row) => trendCell(row.change, (direction) => `Score ${direction}`),
  },
  {
    key: 'open',
    header: 'Open',
    headerHidden: true,
    align: 'end',
    cell: (row) => ({
      kind: 'link',
      path: `/m/${row.code}`,
      label: `Open ${row.name}`,
    }),
  },
];

const ROW: Row = {
  code: 'WC024',
  name: 'Stellenbosch',
  town: 'Stellenbosch',
  rank: 8,
  change: -0.3,
};

async function render(rows: readonly Row[], inputs: Record<string, unknown> = {}) {
  TestBed.configureTestingModule({ providers: [provideRouter([])] });

  const fixture = TestBed.createComponent<DataTable<Row>>(DataTable);
  fixture.componentRef.setInput('columns', COLUMNS);
  fixture.componentRef.setInput('rows', rows);
  fixture.componentRef.setInput('rowKey', (row: Row) => row.code);
  fixture.componentRef.setInput('label', 'National ranking');

  for (const [key, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(key, value);
  }

  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

describe('DataTable', () => {
  it('draws a header per column and a cell per row', async () => {
    const el = await render([ROW]);

    expect([...el.querySelectorAll('th')].map((th) => th.textContent?.trim())).toEqual([
      'Rank',
      'Municipality',
      'Seat Town',
      'Trend',
      'Open',
    ]);
    expect(el.querySelectorAll('tbody tr')).toHaveLength(1);
    expect(el.querySelector('.table__pill')?.textContent?.trim()).toBe('#8');
    expect(el.querySelector('.table__text')?.textContent?.trim()).toBe('Stellenbosch');
  });

  it('hides a header visually without dropping it from the accessibility tree', async () => {
    const el = await render([ROW]);
    const headers = el.querySelectorAll('th span');

    expect(headers[4].classList).toContain('table__sr-only');
    expect(headers[4].textContent?.trim()).toBe('Open');
  });

  it('points a trend chip the way the change went', async () => {
    const el = await render([ROW]);
    const trend = el.querySelector('.table__trend');

    expect(trend?.getAttribute('data-direction')).toBe('down');
    expect(trend?.textContent).toContain('Score down');
  });

  it('reads a zero change as no change and a missing one as no data', async () => {
    const el = await render([
      { ...ROW, code: 'A', change: 0 },
      { ...ROW, code: 'B', change: null },
    ]);
    const rows = el.querySelectorAll('tbody tr');

    expect(rows[0].querySelector('.table__trend')?.getAttribute('data-direction')).toBe(
      'flat',
    );
    expect(rows[1].querySelector('.table__trend')).toBeNull();
    expect(rows[1].querySelector('.table__empty-cell')).not.toBeNull();
  });

  it('names the row link for a screen reader', async () => {
    const el = await render([ROW]);
    const link = el.querySelector('.table__open');

    expect(link?.getAttribute('href')).toBe('/m/WC024');
    expect(link?.getAttribute('aria-label')).toBe('Open Stellenbosch');
  });

  it('spans the empty message across every column', async () => {
    const el = await render([], { emptyMessage: 'No municipalities match that.' });
    const cell = el.querySelector('.table__nothing');

    expect(cell?.textContent?.trim()).toBe('No municipalities match that.');
    expect(cell?.getAttribute('colspan')).toBe('5');
  });

  it('fills a score capsule with the colour the column chose', async () => {
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const fixture = TestBed.createComponent<DataTable<Row>>(DataTable);
    fixture.componentRef.setInput('columns', [
      {
        key: 'score',
        header: 'Score',
        cell: () => ({ kind: 'score', text: '8', colour: 'rgb(1, 2, 3)' }),
      },
    ] satisfies DataTableColumn<Row>[]);
    fixture.componentRef.setInput('rows', [ROW]);
    fixture.componentRef.setInput('rowKey', (row: Row) => row.code);
    fixture.componentRef.setInput('label', 'Metrics');
    await fixture.whenStable();

    const score = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '.table__score',
    );
    expect(score?.textContent?.trim()).toBe('8');
    expect(score?.style.background).toContain('rgb(1, 2, 3)');
  });

  it('marks itself busy while a page is loading', async () => {
    const el = await render([ROW], { loading: true });

    expect(el.querySelector('table')?.getAttribute('aria-busy')).toBe('true');
  });
});
