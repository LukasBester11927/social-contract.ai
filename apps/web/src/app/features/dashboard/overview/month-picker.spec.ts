import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDatepicker } from '@angular/material/datepicker';
import { By } from '@angular/platform-browser';
import { describe, expect, it, vi } from 'vitest';
import { MonthPicker } from './month-picker';

@Component({
  selector: 'sc-test-host',
  imports: [MonthPicker],
  template: `
    <sc-month-picker
      label="From month"
      [value]="value()"
      min="2025-06"
      max="2026-09"
      (monthChange)="picked.set($event)"
    />
  `,
})
class TestHost {
  readonly value = signal('2026-04');
  readonly picked = signal<string | null>(null);
}

async function mount() {
  const fixture = TestBed.createComponent(TestHost);
  fixture.detectChanges();
  await fixture.whenStable();

  return fixture;
}

describe('MonthPicker', () => {
  it('shows the month it holds, and nothing finer', async () => {
    const fixture = await mount();
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;

    expect(input.value).toMatch(/Apr\w* 2026/);
  });

  it('closes on a month, and hands it back as YYYY-MM', async () => {
    const fixture = await mount();
    const picker = fixture.debugElement
      .query(By.directive(MatDatepicker))
      .injector.get(MatDatepicker);

    // Spied rather than read back off `opened`, which stays true under jsdom:
    // closing waits on an animation that never runs there.
    const close = vi.spyOn(picker, 'close');

    picker.open();
    // What the month grid emits: the 1st of the month picked, local time.
    picker.monthSelected.emit(new Date(2025, 8, 1));
    fixture.detectChanges();

    expect(fixture.componentInstance.picked()).toBe('2025-09');
    expect(close).toHaveBeenCalled();
  });
});
