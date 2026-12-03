import { describe, expect, it } from 'vitest';
import {
  municipalityCreateSchema,
  municipalitySlug,
  municipalityUpdateSchema,
} from './admin-municipalities.schemas';

/** The four fields a create cannot do without. */
const MINIMUM = {
  name: 'Swartland',
  demarcationCode: 'WC015',
  province: 'WC',
  type: 'local',
};

describe('municipalityCreateSchema', () => {
  it('upper-cases the demarcation code, so the register has one spelling', () => {
    const parsed = municipalityCreateSchema.parse({
      ...MINIMUM,
      demarcationCode: 'wc015',
    });

    expect(parsed.demarcationCode).toBe('WC015');
  });

  it('creates unpublished unless asked otherwise', () => {
    expect(municipalityCreateSchema.parse(MINIMUM).isPublished).toBe(false);
  });

  it('reads "false" as false, which z.coerce.boolean cannot', () => {
    const parsed = municipalityCreateSchema.parse({ ...MINIMUM, isPublished: 'false' });

    expect(parsed.isPublished).toBe(false);
  });

  it('accepts a real boolean, because a JSON body reaches the same schema', () => {
    const parsed = municipalityCreateSchema.parse({ ...MINIMUM, isPublished: true });

    expect(parsed.isPublished).toBe(true);
  });

  it('reads a blank optional field as nothing, not as an empty string', () => {
    const parsed = municipalityCreateSchema.parse({ ...MINIMUM, seatTown: '  ' });

    // Null here and undefined on an omitted field, which the create path
    // treats alike: both write null. The distinction only earns its keep on
    // the PATCH, where null is "clear this".
    expect(parsed.seatTown).toBeNull();
  });
});

describe('municipalityUpdateSchema', () => {
  it('reads a blank number as cleared, not as zero', () => {
    const parsed = municipalityUpdateSchema.parse({ population: '' });

    // The whole reason `clearableNumber` exists: `Number('')` is 0, so
    // `z.coerce.number()` would record a municipality with nobody in it.
    expect(parsed.population).toBeNull();
  });

  it('reads a number sent as a string, which is all multipart can send', () => {
    const parsed = municipalityUpdateSchema.parse({
      latitude: '-33.550000',
      population: '121000',
    });

    expect(parsed.latitude).toBe(-33.55);
    expect(parsed.population).toBe(121000);
  });

  it('refuses coordinates off the globe before the check constraint has to', () => {
    expect(municipalityUpdateSchema.safeParse({ latitude: '200' }).success).toBe(false);
    expect(municipalityUpdateSchema.safeParse({ longitude: '-400' }).success).toBe(
      false,
    );
  });

  it('refuses a population that is not a number at all', () => {
    expect(municipalityUpdateSchema.safeParse({ population: 'many' }).success).toBe(
      false,
    );
  });

  it('refuses a website that is not an address', () => {
    expect(
      municipalityUpdateSchema.safeParse({ websiteUrl: 'swartland' }).success,
    ).toBe(false);
    expect(
      municipalityUpdateSchema.safeParse({ websiteUrl: 'https://swartland.gov.za' })
        .success,
    ).toBe(true);
  });

  it('reads a blank clearable text field as a deliberate clear', () => {
    expect(municipalityUpdateSchema.parse({ summary: '' }).summary).toBeNull();
    expect(municipalityUpdateSchema.parse({}).summary).toBeUndefined();
  });
});

describe('municipalitySlug', () => {
  it('strips the punctuation a name carries', () => {
    expect(municipalitySlug("Bitou Municipality's Seat")).toBe(
      'bitou-municipalitys-seat',
    );
  });

  it('comes back empty for a name with nothing to build on', () => {
    // The caller turns this into a 422 asking for a slug, rather than
    // storing a row addressed by the empty string.
    expect(municipalitySlug('!!!')).toBe('');
  });
});
