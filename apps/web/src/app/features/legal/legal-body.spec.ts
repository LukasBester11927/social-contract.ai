import { EMPTY_LEGAL_BODY, legalBody } from './legal-body';

describe('legalBody', () => {
  it('reads paragraphs before the first heading as the intro', () => {
    const body = legalBody({
      blocks: [
        { type: 'paragraph', text: 'By using this website you agree.' },
        { type: 'heading', text: 'Permitted Use' },
        { type: 'paragraph', text: 'You may read it.' },
      ],
    });

    expect(body.intro).toEqual([
      { type: 'paragraph', text: 'By using this website you agree.' },
    ]);
    expect(body.sections).toEqual([
      {
        heading: 'Permitted Use',
        blocks: [{ type: 'paragraph', text: 'You may read it.' }],
      },
    ]);
  });

  it('gathers every paragraph under the heading above it', () => {
    const body = legalBody({
      blocks: [
        { type: 'heading', text: 'One' },
        { type: 'paragraph', text: 'First.' },
        { type: 'paragraph', text: 'Second.' },
        { type: 'heading', text: 'Two' },
        { type: 'paragraph', text: 'Third.' },
      ],
    });

    expect(body.intro).toEqual([]);
    expect(body.sections).toEqual([
      {
        heading: 'One',
        blocks: [
          { type: 'paragraph', text: 'First.' },
          { type: 'paragraph', text: 'Second.' },
        ],
      },
      { heading: 'Two', blocks: [{ type: 'paragraph', text: 'Third.' }] },
    ]);
  });

  it('keeps a heading that has nothing under it yet', () => {
    const body = legalBody({ blocks: [{ type: 'heading', text: 'Governing Law' }] });

    expect(body.sections).toEqual([{ heading: 'Governing Law', blocks: [] }]);
  });

  it('drops blocks it does not know how to draw', () => {
    const body = legalBody({
      blocks: [
        { type: 'heading', text: 'One' },
        { type: 'table', rows: [] },
        { type: 'paragraph' },
        { type: 'paragraph', text: '   ' },
        null,
        'a string',
        { type: 'paragraph', text: 'Kept.' },
      ],
    });

    expect(body.sections).toEqual([
      { heading: 'One', blocks: [{ type: 'paragraph', text: 'Kept.' }] },
    ]);
  });

  it('keeps a list in order under its heading', () => {
    const body = legalBody({
      blocks: [
        { type: 'heading', text: 'Sources' },
        { type: 'paragraph', text: 'Including:' },
        { type: 'list', items: ['Municipalities;', 'Stats SA.'] },
        { type: 'paragraph', text: 'And more.' },
      ],
    });

    expect(body.sections).toEqual([
      {
        heading: 'Sources',
        blocks: [
          { type: 'paragraph', text: 'Including:' },
          { type: 'list', items: ['Municipalities;', 'Stats SA.'] },
          { type: 'paragraph', text: 'And more.' },
        ],
      },
    ]);
  });

  it('drops blank list items, and a list left with none', () => {
    const body = legalBody({
      blocks: [
        { type: 'heading', text: 'One' },
        { type: 'list', items: ['Kept', '  ', 7, null] },
        { type: 'list', items: ['', ' '] },
        { type: 'list', items: 'not an array' },
      ],
    });

    expect(body.sections).toEqual([
      { heading: 'One', blocks: [{ type: 'list', items: ['Kept'] }] },
    ]);
  });

  it('gives an empty body for anything that is not a block list', () => {
    for (const value of [undefined, null, {}, { blocks: 'nope' }, [], 7]) {
      expect(legalBody(value)).toEqual(EMPTY_LEGAL_BODY);
    }
  });
});
