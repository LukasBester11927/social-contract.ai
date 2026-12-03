# shared-ui

Presentational Angular components shared by the web app. Nothing in here talks
to the API or to the router's state: components take inputs and emit outputs,
and the feature using them owns the data.

Colours, radii and shadows come from the `--sc-*` custom properties defined in
`apps/web/src/styles/_theme.scss`. That is the one dependency these components
have on the app, and it is deliberate: a rebrand edits one file.

## `sc-data-table`

The product's one table. Generic over the row type, configured by a list of
columns rather than by projected templates, so the logic that turns a row into
a cell is a pure function you can test without a fixture.

```ts
const COLUMNS: readonly DataTableColumn<Row>[] = [
  { key: 'rank', header: 'Rank', cell: (row) => pillCell(`#${row.position}`) },
  { key: 'name', header: 'Municipality', cell: (row) => textCell(row.name, 'strong') },
  {
    key: 'trend',
    header: 'Trend',
    cell: (row) => trendCell(row.change, (direction) => `Score ${direction}`),
  },
  {
    key: 'open',
    header: 'Open the municipality',
    headerHidden: true,
    align: 'end',
    cell: (row) => ({ kind: 'link', path: `/explore/${row.slug}`, label: row.name }),
  },
];
```

```html
<sc-data-table
  [columns]="columns"
  [rows]="rows()"
  [rowKey]="rowKey"
  label="2026 national ranking"
  [loading]="isLoading()"
  emptyMessage="No municipalities match that filter."
/>
```

A cell is one of a fixed set of kinds: `text` (with a `strong` or `muted`
tone), `pill`, `trend`, `link` and `empty`. That list is the point. A table
whose cells can be anything is a `<table>` with extra steps, and the reason
every table in the product looks the same is that none of them can invent a
cell. Adding a kind is a change here, on purpose.

Paging is not built in. A table that shows everything it has should not carry a
pager it has to switch off, so compose `sc-table-pagination` underneath when
you need one. `apps/web/src/app/features/awards/ranking` is the worked example:
columns in `ranking-columns.ts`, URL-backed filter in `ranking-query.ts`.

## Running unit tests

Run `nx test shared-ui` to execute the unit tests.
