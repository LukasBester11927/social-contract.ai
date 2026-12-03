import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import type { PillarLookup } from '@social-contracts/shared/api-types';
import { LookupsService } from '../../../core/lookups.service';
import { PillarGuideDialog } from './pillar-guide-dialog';

function pillarRow(
  code: string,
  name: string,
  description: string | null,
): PillarLookup {
  return { id: code, code, name, description, iconKey: null, colourToken: null };
}

describe('PillarGuideDialog', () => {
  function render(state: { pillars?: PillarLookup[]; hasFailed?: boolean }) {
    const close = vi.fn();

    TestBed.configureTestingModule({
      providers: [
        { provide: MatDialogRef, useValue: { close } },
        {
          provide: LookupsService,
          useValue: {
            pillars: signal(state.pillars ?? []),
            hasFailed: signal(state.hasFailed ?? false),
          },
        },
      ],
    });

    const fixture = TestBed.createComponent(PillarGuideDialog);
    fixture.detectChanges();

    return { element: fixture.nativeElement as HTMLElement, close };
  }

  it('lists every pillar with its definition, in register order', () => {
    const { element } = render({
      pillars: [
        pillarRow('audit_outcomes', 'Audit Outcomes', 'How clean the books are.'),
        pillarRow('service_delivery', 'Service Delivery', 'Whether water arrives.'),
      ],
    });

    const items = [...element.querySelectorAll('.pillars__item')].map((item) => ({
      name: item.querySelector('.pillars__name')?.textContent?.trim(),
      description: item.querySelector('.pillars__description')?.textContent?.trim(),
    }));

    expect(items).toEqual([
      { name: 'Audit Outcomes', description: 'How clean the books are.' },
      { name: 'Service Delivery', description: 'Whether water arrives.' },
    ]);
    expect(element.querySelector('h2')?.textContent).toContain('The 2 pillars');
  });

  it('shows a pillar with no definition under its name alone', () => {
    const { element } = render({
      pillars: [pillarRow('new_pillar', 'New Pillar', null)],
    });

    expect(element.querySelector('.pillars__name')?.textContent).toContain(
      'New Pillar',
    );
    expect(element.querySelector('.pillars__description')).toBeNull();
  });

  it('says so when the lookups could not be loaded', () => {
    const { element } = render({ hasFailed: true });

    expect(element.querySelector('.pillars')).toBeNull();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain(
      'could not be loaded',
    );
  });

  it('closes from the footer button', () => {
    const { element, close } = render({ pillars: [] });

    element.querySelector<HTMLButtonElement>('.dialog__footer button')?.click();

    expect(close).toHaveBeenCalled();
  });
});
