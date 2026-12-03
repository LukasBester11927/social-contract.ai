import type { PillarScore } from '@social-contracts/shared/api-types';
import { describe, expect, it } from 'vitest';
import { inTabOrder } from './dashboard-tabs';

const pillar = (code: string, name: string) =>
  ({ pillar: { id: code, code, name, iconKey: null } }) as PillarScore;

describe('inTabOrder', () => {
  it('orders and names the pillars as the tab bar does', () => {
    const result = inTabOrder([
      pillar('financial_management', 'Financial Management'),
      pillar('procurement_scm', 'Procurement & Supply Chain Management'),
      pillar('audit_outcomes', 'Audit Outcomes'),
    ]);
    expect(result.map((r) => r.label)).toEqual([
      'Audit Outcomes',
      'Procurement & SCM',
      'Financial Management',
    ]);
  });

  it('keeps a pillar with no tab, last and under its own name', () => {
    const result = inTabOrder([
      pillar('new_pillar', 'New Pillar'),
      pillar('audit_outcomes', 'Audit Outcomes'),
    ]);
    expect(result.map((r) => r.label)).toEqual(['Audit Outcomes', 'New Pillar']);
  });
});
