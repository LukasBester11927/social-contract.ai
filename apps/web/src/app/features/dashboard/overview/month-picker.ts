import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { provideNativeDateAdapter } from '@angular/material/core';
import { type MatDatepicker, MatDatepickerModule } from '@angular/material/datepicker';
import { MatIconModule } from '@angular/material/icon';
import { PHONE_QUERY, mediaQuery } from '../../../core/media-query';

/** `2026-09` as the 1st of that month, local time, which is what the calendar works in. */
function toDate(month: string): Date | null {
  if (!month) {
    return null;
  }

  const [year, number] = month.split('-').map(Number);
  return new Date(year, number - 1, 1);
}

/**
 * One month, picked from a calendar: years first, then the months of the
 * year chosen, and it closes on the month.
 *
 * Material's datepicker with no day view. `startView="multi-year"` opens on
 * the years, and `monthSelected` fires from the month grid, where the
 * picker would otherwise go on to ask for a day; closing it there is what
 * makes it a month picker. The window it feeds has no use for a day.
 *
 * The native date adapter, provided here rather than in `app.config.ts`, so
 * neither it nor the datepicker reaches the initial bundle. Its display
 * format is `month: 'short', year: 'numeric'`, which is what the input shows:
 * `Sep 2026`.
 *
 * The input is read-only and opens the calendar on a click, Enter or Space,
 * and on Alt+Down, which the datepicker handles itself. Typing a month was
 * left out: the calendar can only offer months the data covers, and a typed
 * one would need its own refusal for every month it cannot.
 *
 * On a phone the calendar opens as Material's touch dialog rather than a
 * popup anchored to the pill. The popup's month and year cells are sized for
 * a pointer, and the dialog gives them the width of the screen instead.
 */
@Component({
  selector: 'sc-month-picker',
  imports: [MatDatepickerModule, MatIconModule],
  providers: [
    provideNativeDateAdapter({
      parse: { dateInput: { month: 'short', year: 'numeric' } },
      display: {
        dateInput: { month: 'short', year: 'numeric' },
        monthYearLabel: { month: 'short', year: 'numeric' },
        dateA11yLabel: { month: 'long', year: 'numeric' },
        monthYearA11yLabel: { month: 'long', year: 'numeric' },
      },
    }),
  ],
  template: `
    <label class="month-pill">
      <span class="sc-visually-hidden">{{ label() }}</span>
      <input
        class="month-pill__input"
        readonly
        [matDatepicker]="picker"
        [value]="date()"
        [min]="minDate()"
        [max]="maxDate()"
        (click)="picker.open()"
        (keydown.enter)="open($event, picker)"
        (keydown.space)="open($event, picker)"
      />
      <mat-icon aria-hidden="true">calendar_month</mat-icon>
    </label>
    <mat-datepicker
      #picker
      startView="multi-year"
      [touchUi]="phone()"
      (monthSelected)="pick($event, picker)"
    />
  `,
  styleUrl: './month-picker.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MonthPicker {
  /** `YYYY-MM`. */
  readonly value = input.required<string>();
  /** The earliest month that can be picked, `YYYY-MM`. */
  readonly min = input<string>('');
  /** The latest month that can be picked, `YYYY-MM`. */
  readonly max = input<string>('');
  /** What a screen reader calls the field, "From month". */
  readonly label = input.required<string>();

  /** The month picked, `YYYY-MM`. */
  readonly monthChange = output<string>();

  protected readonly phone = mediaQuery(PHONE_QUERY);

  protected readonly date = computed(() => toDate(this.value()));
  protected readonly minDate = computed(() => toDate(this.min()));

  /** The last day of the latest month, so the whole of it stays pickable. */
  protected readonly maxDate = computed(() => {
    const first = toDate(this.max());
    return first ? new Date(first.getFullYear(), first.getMonth() + 1, 0) : null;
  });

  protected open(event: Event, picker: MatDatepicker<Date>): void {
    event.preventDefault();
    picker.open();
  }

  protected pick(chosen: Date, picker: MatDatepicker<Date>): void {
    const month = `${chosen.getFullYear()}-${String(chosen.getMonth() + 1).padStart(2, '0')}`;

    picker.close();
    this.monthChange.emit(month);
  }
}
