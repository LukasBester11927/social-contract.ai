import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { Seo } from './seo';

const page = {
  title: 'Explore | Social Contract',
  description: 'Find a municipality.',
};

describe('Seo', () => {
  let head: HTMLHeadElement;

  function setUp(shippedRobots: string | null = null): Seo {
    head = TestBed.inject(DOCUMENT).head;
    if (shippedRobots !== null) {
      const tag = TestBed.inject(DOCUMENT).createElement('meta');
      tag.setAttribute('name', 'robots');
      tag.setAttribute('content', shippedRobots);
      head.appendChild(tag);
    }
    return TestBed.inject(Seo);
  }

  const content = (selector: string) =>
    head.querySelector(selector)?.getAttribute('content') ?? null;

  afterEach(() => {
    head
      .querySelectorAll('meta[name], meta[property], link[rel="canonical"], script')
      .forEach((node) => node.remove());
  });

  it('describes the page in the title, description and social card tags', () => {
    setUp().describe(page, '/explore', true);

    expect(TestBed.inject(DOCUMENT).title).toBe(page.title);
    expect(content('meta[name="description"]')).toBe(page.description);
    expect(content('meta[property="og:title"]')).toBe(page.title);
    expect(content('meta[name="twitter:description"]')).toBe(page.description);
    expect(content('meta[property="og:image"]')).toMatch(/^https?:\/\/.+\/previews\//);
  });

  it('drops the query string and fragment from the canonical link', () => {
    setUp().describe(page, '/explore?province=EC&page=2#results', true);

    const canonical = head.querySelector('link[rel="canonical"]')?.getAttribute('href');
    expect(canonical).toMatch(/^https?:\/\/[^/]+\/explore$/);
    expect(content('meta[property="og:url"]')).toBe(canonical);
  });

  it('keeps a single canonical link across navigations', () => {
    const seo = setUp();
    seo.describe(page, '/explore', true);
    seo.describe(page, '/contact', true);

    expect(head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
  });

  it('marks a private page noindex and lifts it again on a public one', () => {
    const seo = setUp();

    seo.describe(page, '/dashboard', false);
    expect(content('meta[name="robots"]')).toBe('noindex');

    seo.describe(page, '/explore', true);
    expect(head.querySelector('meta[name="robots"]')).toBeNull();
  });

  // The sandbox build ships this tag in index.html. Removing it on a public
  // page would put the QA copy in search results beside the real site.
  it('never loosens the robots tag index.html shipped with', () => {
    const seo = setUp('noindex, nofollow');

    seo.describe(page, '/explore', true);
    expect(content('meta[name="robots"]')).toBe('noindex, nofollow');

    seo.describe(page, '/dashboard', false);
    expect(content('meta[name="robots"]')).toBe('noindex, nofollow');
  });

  it('adds the organisation and site structured data once', () => {
    setUp();
    TestBed.inject(Seo);

    const scripts = head.querySelectorAll('script[type="application/ld+json"]');
    expect(scripts).toHaveLength(1);
    expect(JSON.parse(scripts[0].textContent ?? '')['@graph']).toHaveLength(2);
  });
});
