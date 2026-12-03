import { TestBed } from '@angular/core/testing';
import { StatTile } from './stat-tile';

async function render(inputs: Record<string, unknown>) {
  const fixture = TestBed.createComponent(StatTile);
  for (const [key, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(key, value);
  }
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

describe('StatTile', () => {
  it('renders the label and value', async () => {
    const el = await render({
      label: 'Households with piped water',
      value: '412 908',
    });

    expect(el.querySelector('.stat-tile__label')?.textContent).toContain(
      'Households with piped water',
    );
    expect(el.querySelector('.stat-tile__value')?.textContent).toContain('412 908');
  });

  it('omits the delta when none is supplied', async () => {
    const el = await render({ label: 'Refuse removal', value: '78%' });

    expect(el.querySelector('.stat-tile__delta')).toBeNull();
  });

  it('marks a rise favourable when higher is better', async () => {
    const el = await render({
      label: 'Refuse removal',
      value: '78%',
      delta: 0.042,
    });

    const delta = el.querySelector('.stat-tile__delta');
    expect(delta?.textContent?.trim()).toBe('+4.2%');
    expect(delta?.classList).toContain('stat-tile__delta--favourable');
  });

  it('marks a rise unfavourable when lower is better', async () => {
    const el = await render({
      label: 'Water losses',
      value: '31%',
      delta: 0.042,
      higherIsBetter: false,
    });

    expect(el.querySelector('.stat-tile__delta')?.classList).toContain(
      'stat-tile__delta--unfavourable',
    );
  });

  it('treats a zero delta as no change', async () => {
    const el = await render({ label: 'Refuse removal', value: '78%', delta: 0 });

    const delta = el.querySelector('.stat-tile__delta');
    expect(delta?.textContent?.trim()).toBe('no change');
    expect(delta?.classList).not.toContain('stat-tile__delta--favourable');
    expect(delta?.classList).not.toContain('stat-tile__delta--unfavourable');
  });
});
