import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import {
  type AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  type ValidationErrors,
  Validators,
} from '@angular/forms';
import { map, startWith, switchMap } from 'rxjs';

/** The two date controls, as `<input type="date">` gives them: `YYYY-MM-DD`, or empty. */
export type PeriodRangeGroup = FormGroup<{
  start: FormControl<string>;
  end: FormControl<string>;
}>;

/**
 * Refuse an end date that is not after the start, as the API does.
 *
 * On the group rather than on either control, because neither date is wrong
 * by itself. Comparing the strings is correct for ISO dates. Silent while
 * either is still empty, which is the `required` error's job or, on the
 * create form, not an error at all.
 */
function endsAfterStart(group: AbstractControl): ValidationErrors | null {
  const { start, end } = group.value as { start: string; end: string };

  return start && end && end <= start ? { endBeforeStart: true } : null;
}

/**
 * Both dates or neither: the create form's rule, since a municipality can be
 * added without readings but readings cannot be filed against half a range.
 */
function bothOrNeither(group: AbstractControl): ValidationErrors | null {
  const { start, end } = group.value as { start: string; end: string };

  return Boolean(start) === Boolean(end) ? null : { incompleteRange: true };
}

/**
 * The group the fields bind to.
 *
 * @param required True where an upload is the whole point of the form, so
 *   both dates are always needed. False on the create form, where the
 *   spreadsheet is optional and so are its dates, as long as they come as a
 *   pair.
 * @param initial Dates to start from, such as the current period's.
 */
export function periodRangeGroup(
  required: boolean,
  initial: { start: string; end: string } = { start: '', end: '' },
): PeriodRangeGroup {
  const controlValidators = required ? [Validators.required] : [];

  return new FormGroup(
    {
      start: new FormControl(initial.start, {
        nonNullable: true,
        validators: controlValidators,
      }),
      end: new FormControl(initial.end, {
        nonNullable: true,
        validators: controlValidators,
      }),
    },
    { validators: required ? [endsAfterStart] : [endsAfterStart, bothOrNeither] },
  );
}

/**
 * The first and last day a spreadsheet of readings covers.
 *
 * Two native date inputs rather than Material's range picker, matching the
 * publication form's date and needing no date adapter. Any range is allowed:
 * a period is its two dates and nothing else, and the API files whatever
 * range it is sent, creating the period when the register has none.
 */
@Component({
  selector: 'sc-period-range-fields',
  imports: [ReactiveFormsModule],
  template: `
    <div class="form__row" [formGroup]="group()">
      <div class="sc-field">
        <label class="sc-label" [for]="idPrefix() + '-start'">
          Covers from
          @if (required()) {
            <span class="sc-required" aria-hidden="true">*</span>
          }
        </label>
        <input
          [id]="idPrefix() + '-start'"
          class="sc-input"
          type="date"
          formControlName="start"
          [attr.aria-invalid]="startInvalid()"
        />
        @if (startInvalid()) {
          <p class="sc-error">Give the first day the spreadsheet covers.</p>
        }
      </div>

      <div class="sc-field">
        <label class="sc-label" [for]="idPrefix() + '-end'">
          Covers to
          @if (required()) {
            <span class="sc-required" aria-hidden="true">*</span>
          }
        </label>
        <input
          [id]="idPrefix() + '-end'"
          class="sc-input"
          type="date"
          formControlName="end"
          [min]="group().controls.start.value"
          [attr.aria-invalid]="endInvalid()"
        />
        @if (endInvalid()) {
          <p class="sc-error">{{ endMessage() }}</p>
        }
      </div>
    </div>

    <p class="field__hint">
      Both days are included. Uploading for dates that overlap data already on file for
      this municipality replaces that data: the earlier upload is kept on record but is
      no longer shown.
    </p>
  `,
  styleUrls: ['../admin-dialog.scss'],
  styles: `
    :host {
      display: grid;
      gap: 1rem;
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PeriodRangeFields {
  readonly group = input.required<PeriodRangeGroup>();
  /** Prefixes the input ids, which have to be unique on the page. */
  readonly idPrefix = input.required<string>();
  readonly required = input(true);

  /**
   * Ticks on every value, status and touched change in the group.
   *
   * The form's state is not a signal, and the parent marks the group touched
   * from its own submit handler. Without this the app being zoneless and this
   * component OnPush means nothing here re-renders, and a submit with the
   * dates left empty shows no error beside them. A fresh object each time,
   * because a signal holding an equal value does not notify.
   */
  private readonly changed = toSignal(
    toObservable(this.group).pipe(
      switchMap((group) => group.events.pipe(startWith(null))),
      map(() => ({})),
    ),
    { initialValue: {} },
  );

  protected readonly startInvalid = computed(() => {
    this.changed();
    const control = this.group().controls.start;

    return control.invalid && (control.touched || control.dirty);
  });

  protected readonly endInvalid = computed(() => {
    this.changed();
    const group = this.group();
    const control = group.controls.end;
    const shown = control.touched || control.dirty || group.touched;

    return (
      shown &&
      (control.invalid ||
        group.hasError('endBeforeStart') ||
        group.hasError('incompleteRange'))
    );
  });

  protected readonly endMessage = computed(() => {
    this.changed();
    const group = this.group();

    if (group.hasError('endBeforeStart')) {
      return 'The last day has to be after the first.';
    }

    if (group.hasError('incompleteRange')) {
      return 'Give both days, or neither.';
    }

    return 'Give the last day the spreadsheet covers.';
  });
}
