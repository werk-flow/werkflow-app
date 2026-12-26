import { expect, test } from 'bun:test';

import { parsePhotoCaseListQuery } from './list-page';

test('reads the stage and the page from the address', () => {
  expect(parsePhotoCaseListQuery({ schritt: 'fotos', page: '3' })).toEqual({ stage: 'fotos', page: 3 });
});

test('falls back to the first page of the first stage', () => {
  for (const params of [{}, { schritt: 'neu', page: '-1' }, { schritt: ['fotos', 'bereit'], page: ['2'] }])
    expect(parsePhotoCaseListQuery(params)).toEqual({ stage: 'gesendet', page: 1 });
});
