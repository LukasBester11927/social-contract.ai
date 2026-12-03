import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ContactPrompt } from './contact-prompt/contact-prompt';
import { HomeHero } from './hero/hero';
import { Vision } from './vision/vision';

/**
 * The public landing page, assembled from one component per band.
 *
 * Split that way to keep each stylesheet inside the 4 kB per-component budget
 * in `apps/web/project.json`.
 */
@Component({
  selector: 'sc-home',
  imports: [ContactPrompt, HomeHero, Vision],
  template: `
    <sc-home-hero />
    <sc-vision />
    <sc-contact-prompt />
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Home {}
