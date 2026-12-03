import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import type { AdminUserRecord } from '@social-contracts/shared/api-types';
import { AdminUsersService } from '../../../core/admin-users.service';
import { AuthService } from '../../../core/auth.service';
import { ConfirmService } from '../confirm-dialog/confirm.service';
import { EditUserDialog } from './edit-user-dialog';

const ADMIN: AdminUserRecord = {
  id: 'a0000000-0000-4000-8000-000000000001',
  email: 'admin@example.org',
  displayName: 'Admin',
  role: 'admin',
  emailVerifiedAt: '2026-01-01T00:00:00.000Z',
  lastLoginAt: null,
  disabledAt: null,
  onboardingCompletedAt: '2026-01-01T00:00:00.000Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  municipalities: [],
  hasEveryMunicipality: true,
};

const OTHER: AdminUserRecord = {
  ...ADMIN,
  id: 'b0000000-0000-4000-8000-000000000002',
  email: 'nomsa@example.org',
  role: 'user',
  hasEveryMunicipality: false,
};

describe('EditUserDialog', () => {
  function render(user: AdminUserRecord) {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MAT_DIALOG_DATA, useValue: user },
        { provide: MatDialogRef, useValue: { close: vi.fn() } },
        { provide: AuthService, useValue: { user: signal({ id: ADMIN.id }) } },
        { provide: AdminUsersService, useValue: { update: vi.fn() } },
        { provide: ConfirmService, useValue: { ask: vi.fn() } },
      ],
    });

    const fixture = TestBed.createComponent(EditUserDialog);
    fixture.detectChanges();

    const element: HTMLElement = fixture.nativeElement;

    function find<T extends Element>(selector: string): T {
      const found = element.querySelector<T>(selector);

      if (!found) throw new Error(`No ${selector} in the dialog`);
      return found;
    }

    return {
      role: find<HTMLSelectElement>('#edit-user-role'),
      suspend: find<HTMLInputElement>('input[type="checkbox"]'),
      save: find<HTMLButtonElement>('button[type="submit"]'),
    };
  }

  it("locks the role and the suspension on the admin's own account", () => {
    const { role, suspend, save } = render(ADMIN);

    expect(role.disabled).toBe(true);
    expect(suspend.disabled).toBe(true);
    expect(save.disabled).toBe(false);
  });

  it("leaves both open on somebody else's account", () => {
    const { role, suspend } = render(OTHER);

    expect(role.disabled).toBe(false);
    expect(suspend.disabled).toBe(false);
  });
});
