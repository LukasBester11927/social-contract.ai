import { TestBed } from '@angular/core/testing';
import { TablePagination } from './table-pagination';

async function render(inputs: Record<string, unknown>) {
  const fixture = TestBed.createComponent(TablePagination);
  fixture.componentRef.setInput('page', 1);
  fixture.componentRef.setInput('totalPages', 25);
  fixture.componentRef.setInput('pageSize', 10);

  for (const [key, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(key, value);
  }

  await fixture.whenStable();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('TablePagination', () => {
  it('marks the current page', async () => {
    const { el } = await render({ page: 3 });
    const current = el.querySelector('.pagination__page--current');

    expect(current?.textContent?.trim()).toBe('3');
    expect(current?.getAttribute('aria-current')).toBe('page');
  });

  it('emits the page that was clicked', async () => {
    const { fixture, el } = await render({ page: 1 });
    const emitted: number[] = [];
    fixture.componentInstance.pageChange.subscribe((page) => emitted.push(page));

    const buttons = [...el.querySelectorAll<HTMLButtonElement>('.pagination__page')];
    buttons.find((button) => button.textContent?.trim() === '2')?.click();

    expect(emitted).toEqual([2]);
  });

  it('stays quiet when the current page is clicked again', async () => {
    const { fixture, el } = await render({ page: 2 });
    const emitted: number[] = [];
    fixture.componentInstance.pageChange.subscribe((page) => emitted.push(page));

    el.querySelector<HTMLButtonElement>('.pagination__page--current')?.click();

    expect(emitted).toEqual([]);
  });

  it('emits a new page size', async () => {
    const { fixture, el } = await render({ pageSizeOptions: [10, 25] });
    const emitted: number[] = [];
    fixture.componentInstance.pageSizeChange.subscribe((size) => emitted.push(size));

    const select = el.querySelector('.pagination__select') as HTMLSelectElement;
    select.value = '25';
    select.dispatchEvent(new Event('change'));

    expect(emitted).toEqual([25]);
  });

  it('drops the rows-per-page control when no sizes are offered', async () => {
    const { el } = await render({ pageSizeOptions: [] });

    expect(el.querySelector('.pagination__select')).toBeNull();
  });
});
