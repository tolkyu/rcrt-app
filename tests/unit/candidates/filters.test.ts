import { describe, expect, it } from 'vitest';
import {
  candidateApiFilters,
  candidateListQuery,
  candidatePageUrlSearch,
  hasCandidateFilters,
  parseCandidatePageFilters,
  withCandidateFilters,
  withoutHiddenPoolFilter,
} from '@/lib/candidate-filters';
import {
  candidateFiltersSchema,
  candidateListQuerySchema,
} from '@/lib/schemas/candidate';

const VACANCY = '22222222-2222-4222-8222-222222222222';
const OWNER = '33333333-3333-4333-8333-333333333333';
const VERTICAL = '11111111-1111-4111-8111-111111111111';
const parse = (query: string) =>
  parseCandidatePageFilters(new URLSearchParams(query));

describe('parseCandidatePageFilters [STORY-CAND-04-1]', () => {
  it('reads every filter from the URL', () => {
    expect(
      parse(
        `stage=POLYGRAPH&vacancy=${VACANCY}&vertical=${VERTICAL}&owner=${OWNER}&source=DJINNI&pool=1`,
      ),
    ).toEqual({
      stage: 'POLYGRAPH',
      vacancyId: VACANCY,
      verticalId: VERTICAL,
      ownerId: OWNER,
      source: 'DJINNI',
      poolOnly: true,
    });
  });

  it.each([
    ['unknown stage', 'stage=DONE'],
    ['lower-case stage', 'stage=new'],
    ['malformed id', 'vacancy=1 OR 1=1'],
    ['repeated key', `owner=${OWNER}&owner=${VACANCY}`],
    ['unknown source', 'source=FAX'],
    ['pool other than 1', 'pool=true'],
    ['a search text', 'q=Мельник'],
  ])('drops %s', (_name, query) => {
    expect(parse(query)).toEqual({});
  });

  it('lower-cases ids, so one object has one cache key', () => {
    expect(parse(`vacancy=${VACANCY.toUpperCase()}`).vacancyId).toBe(VACANCY);
  });
});

describe('candidatePageUrlSearch', () => {
  it('round-trips and never writes a search text', () => {
    const filters = parse(`stage=OFFER&owner=${OWNER}&pool=1`);
    expect(candidatePageUrlSearch(filters)).toBe(
      `stage=OFFER&owner=${OWNER}&pool=1`,
    );
    expect(parse(candidatePageUrlSearch(filters))).toEqual(filters);
    expect(candidatePageUrlSearch({})).toBe('');
  });
});

describe('withCandidateFilters', () => {
  it('sets and clears single fields without touching the others', () => {
    const base = parse(`stage=NEW&source=OTHER`);
    expect(withCandidateFilters(base, { vacancyId: VACANCY })).toEqual({
      stage: 'NEW',
      source: 'OTHER',
      vacancyId: VACANCY,
    });
    expect(withCandidateFilters(base, { stage: undefined })).toEqual({
      source: 'OTHER',
    });
    expect(
      hasCandidateFilters(
        withCandidateFilters(base, { stage: undefined, source: undefined }),
      ),
    ).toBe(false);
  });
});

describe('withoutHiddenPoolFilter: «Лише резерв» only for callers who see it', () => {
  it('drops a shared pool=1 for a caller without pool status', () => {
    const shared = parse(`pool=1&stage=NEW`);
    expect(withoutHiddenPoolFilter(shared, false)).toEqual({ stage: 'NEW' });
    expect(withoutHiddenPoolFilter(shared, true)).toEqual(shared);
  });
});

describe('candidateApiFilters and candidateListQuery', () => {
  const filters = parse(
    `stage=TL_INTERVIEW&vacancy=${VACANCY}&vertical=${VERTICAL}&owner=${OWNER}&source=TELEGRAM&pool=1`,
  );

  it('widens single values to lists that the API schema accepts', () => {
    const api = candidateApiFilters(filters);
    expect(api.stage).toEqual(['TL_INTERVIEW']);
    expect(api.source).toEqual(['TELEGRAM']);
    expect(candidateFiltersSchema.parse(api)).toEqual(api);
  });

  it('builds the GET query that the list schema parses back to the same filters', () => {
    const api = candidateApiFilters(filters);
    const query = candidateListQuery(api, 'sealed_cursor-1');
    const parsed = candidateListQuerySchema.parse(
      Object.fromEntries(new URLSearchParams(query)),
    );
    expect(parsed).toMatchObject({ ...api, cursor: 'sealed_cursor-1' });
  });

  it('sends no cursor on the first page and no key for an unset filter', () => {
    expect(candidateListQuery(candidateApiFilters({}), null)).toBe('');
  });
});
