import { TestBed } from '@angular/core/testing';
import { InfoTip } from './info-tip';

async function render(inputs: Record<string, unknown>) {
  const fixture = TestBed.createComponent(InfoTip);
  for (const [key, value] of Object.entries(inputs)) {
    fixture.componentRef.setInput(key, value);
  }
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

describe('InfoTip', () => {
  it('names the button after its subject', async () => {
    const el = await render({
      text: 'How clean the books are.',
      subject: 'Audit Outcomes',
    });

    expect(el.querySelector('button')?.getAttribute('aria-label')).toBe(
      'About Audit Outcomes',
    );
  });

  it('is a plain button, so it never submits a form it sits in', async () => {
    const el = await render({ text: 'Anything.', subject: 'Anything' });

    expect(el.querySelector('button')?.getAttribute('type')).toBe('button');
  });
});
