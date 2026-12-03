import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { BrandText } from '../../../layout/brand/brand-text';

interface ServiceCard {
  readonly icon: string;
  readonly title: string;
  readonly body: string;
}

/**
 * The services, in the order the design puts them: the two a visitor can
 * self-serve today, then the ones that start with a conversation, then Phase 2.
 * Publications had a card of their own until they were moved into Phase 2.
 */
const SERVICES: readonly ServiceCard[] = [
  {
    icon: 'pie_chart',
    title: 'Governance Intelligence Platforms',
    body: 'Integrate fragmented governance data into unified intelligence. Equip executives with real-time performance insights, risk detection and evidence-based decision support.',
  },
  {
    icon: 'analytics',
    title: 'Predictive Dashboards & Forecasting',
    body: 'Model government trajectories, forecast pressures, identify infrastructure vulnerabilities and anticipate emerging risks.',
  },
  {
    icon: 'analytics',
    title: 'Publications',
    body: 'Browse our library of data-driven intelligence reports showcasing economic competitiveness, infrastructure capacity, investment opportunities and emerging growth corridors across Africa.',
  },
  {
    icon: 'storage',
    title: 'Economic & Investment Intelligence',
    body: 'Access AI-powered intelligence on economic competitiveness, infrastructure capacity and institutional performance. Identify emerging markets, assess investment risks and opportunities, and make informed capital allocation decisions across Africa.',
  },
  {
    icon: 'emoji_events',
    title: 'AI Agents',
    body: 'Deploy specialised AI agents to process institutional data, detect anomalies, evaluate compliance and support executive decisions across government departments.',
  },
  {
    icon: 'emoji_events',
    title: 'The Future of Government in Africa',
    body: 'Partner with social-contract.ai to advance e-governance in the AI age. Build stronger public institutions through predictive analytics, intelligent AI integration and scalable digital infrastructure. Empower governments to serve citizens more effectively across Africa.',
  },
];

/** The service catalogue: a flat grid, three to a row. */
@Component({
  selector: 'sc-service-grid',
  imports: [BrandText, MatIconModule],
  templateUrl: './service-grid.html',
  styleUrl: './service-grid.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ServiceGrid {
  protected readonly services = SERVICES;
}
