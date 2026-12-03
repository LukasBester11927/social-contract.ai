import { ApplicationRef as ApplicationRefLike, resource, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { settledValue } from './resource-value';

describe('settledValue', () => {
  it('hands back the fallback, rather than throwing, once a load has failed', async () => {
    const failing = TestBed.runInInjectionContext(() =>
      resource({
        params: () => signal(1)(),
        loader: async () => {
          throw new Error('500');
        },
        defaultValue: 'empty',
      }),
    );

    await TestBed.inject(ApplicationRefLike).whenStable();

    expect(failing.status()).toBe('error');
    expect(() => failing.value()).toThrow();
    expect(settledValue(failing, 'empty')).toBe('empty');
  });

  it('hands back the value once there is one', async () => {
    const loaded = TestBed.runInInjectionContext(() =>
      resource({ loader: async () => 'loaded', defaultValue: 'empty' }),
    );

    await TestBed.inject(ApplicationRefLike).whenStable();

    expect(settledValue(loaded, 'empty')).toBe('loaded');
  });
});
