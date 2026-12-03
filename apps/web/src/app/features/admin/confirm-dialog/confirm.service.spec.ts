import { OverlayContainer } from '@angular/cdk/overlay';
import { TestBed } from '@angular/core/testing';
import { MATERIAL_ANIMATIONS } from '@angular/material/core';
import type { ConfirmOptions } from './confirm-dialog';
import { ConfirmService } from './confirm.service';

const SUSPEND: ConfirmOptions = {
  title: 'Suspend this account?',
  facts: [{ label: 'Email', value: 'nomsa@example.org' }],
  body: 'They are signed out everywhere at once.',
  note: 'Restore it from the same row.',
  confirmLabel: 'Suspend account',
  tone: 'danger',
};

describe('ConfirmService', () => {
  let overlay: HTMLElement;

  beforeEach(() => {
    // The dialog's open and close animations otherwise hold `afterClosed`
    // back on a timer the test environment never runs out.
    TestBed.configureTestingModule({
      providers: [
        { provide: MATERIAL_ANIMATIONS, useValue: { animationsDisabled: true } },
      ],
    });

    overlay = TestBed.inject(OverlayContainer).getContainerElement();
  });

  /** Open the dialog and render it, returning the answer still to come. */
  function open(options: ConfirmOptions = SUSPEND): Promise<boolean> {
    const answer = TestBed.inject(ConfirmService).ask(options);
    TestBed.tick();
    return answer;
  }

  function button(label: string): HTMLButtonElement {
    const found = Array.from(overlay.querySelectorAll('button')).find(
      (element) => element.textContent?.trim() === label,
    );

    if (!found) throw new Error(`No "${label}" button in the dialog`);
    return found;
  }

  it("draws the caller's words", async () => {
    void open();

    expect(overlay.querySelector('h2')?.textContent).toContain('Suspend this account?');
    expect(overlay.querySelector('dd')?.textContent).toContain('nomsa@example.org');
    expect(overlay.querySelector('[role="note"]')?.textContent).toContain(
      'Restore it from the same row.',
    );
    expect(button('Suspend account').classList).toContain('sc-btn--danger');
  });

  it('answers true from the confirm button', async () => {
    const answer = open();

    button('Suspend account').click();

    expect(await answer).toBe(true);
  });

  it('answers false from Cancel', async () => {
    const answer = open();

    button('Cancel').click();

    expect(await answer).toBe(false);
  });

  /**
   * Cancel is first so that it is what the dialog focuses: Enter pressed by
   * reflex on a dialog that has just opened must not be the thing that acts.
   */
  it('puts Cancel before the action', async () => {
    void open();

    const labels = Array.from(overlay.querySelectorAll('button')).map((element) =>
      element.textContent?.trim(),
    );

    expect(labels).toEqual(['Cancel', 'Suspend account']);
  });

  it('defaults to the primary style', async () => {
    void open({ ...SUSPEND, tone: undefined, confirmLabel: 'Send email' });

    expect(button('Send email').classList).toContain('sc-btn--primary');
    expect(button('Send email').classList).not.toContain('sc-btn--danger');
  });
});
