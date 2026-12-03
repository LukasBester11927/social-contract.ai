import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import type {
  LookupsResponse,
  MunicipalityStatsResponse,
  PillarLookup,
  PillarScore,
} from '@social-contracts/shared/api-types';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthService } from '../../../core/auth.service';
import { MunicipalitiesService } from '../../../core/municipalities.service';
import { RecentlyViewedStore } from '../../../core/recently-viewed';
import { MunicipalityProfile } from './municipality-profile';

function pillar(code: string, name: string): PillarScore {
  return {
    pillar: { id: code, code, name, iconKey: null },
    score: 7.2,
    assessment: null,
    source: 'stored',
    weightApplied: null,
    weightedScore: null,
    weightedContribution: null,
    dataCompleteness: null,
    band: null,
    judgement: null,
    keyUpdate: null,
    metrics: [],
  };
}

/** The index's catalogue, three pillars of which the preview scores one. */
function lookups(): LookupsResponse {
  const entry = (code: string, name: string): PillarLookup => ({
    id: code,
    code,
    name,
    description: null,
    iconKey: null,
    colourToken: null,
  });

  return {
    provinces: [],
    municipalityTypes: [],
    scoreBands: [],
    reportingPeriods: [],
    pillars: [
      entry('audit', 'Audit Outcomes'),
      entry('finance', 'Financial Management'),
      entry('water', 'Water Services'),
    ],
    metricDefinitions: [],
    indexScopes: [],
  };
}

/** A preview response for Kouga, with one pillar shown. */
function preview(): MunicipalityStatsResponse {
  const empty = MunicipalitiesService.emptyStats;

  return {
    ...empty,
    access: 'preview',
    header: { ...empty.header, code: 'EC108', name: 'Kouga', slug: 'kouga' },
    score: { ...empty.score, value: 6.4 },
    pillars: [pillar('audit', 'Audit Outcomes')],
  };
}

describe('MunicipalityProfile', () => {
  let controller: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: { isAuthenticated: signal(false) } },
      ],
    });

    controller = TestBed.inject(HttpTestingController);
    TestBed.inject(RecentlyViewedStore).clear();
  });

  afterEach(() => {
    TestBed.inject(RecentlyViewedStore).clear();
  });

  /**
   * The regression. Recording the visit inside a tracked effect made the
   * effect depend on the store's own signal, so every write re-ran it and the
   * tab hung on the first profile anybody opened.
   */
  it('records the visit once and settles', async () => {
    const fixture = TestBed.createComponent(MunicipalityProfile);
    fixture.componentRef.setInput('slug', 'kouga');
    fixture.detectChanges();

    controller.expectOne('/municipalities/by-slug/kouga/stats').flush(preview());
    // Where the locked pillars' names come from. Unanswered, the pending
    // request keeps the app from ever becoming stable.
    controller.expectOne('/lookups').flush(lookups());
    await fixture.whenStable();

    expect(TestBed.inject(RecentlyViewedStore).codes()).toEqual(['EC108']);
    expect(TestBed.inject(Title).getTitle()).toBe('Kouga | Social Contract');

    const page = fixture.nativeElement as HTMLElement;
    // The overall score leads the list and is not one of the pillars counted.
    expect(page.querySelector('.pillars__row--overall')?.textContent).toContain(
      'Overall SCI Score',
    );
    expect(
      page.querySelectorAll(
        '.pillars__row:not(.pillars__row--locked):not(.pillars__row--overall)',
      ),
    ).toHaveLength(1);
    expect(page.querySelectorAll('.pillars__row--locked')).toHaveLength(2);
    expect(page.textContent).toContain('1 of 3 shown');
  });
});
