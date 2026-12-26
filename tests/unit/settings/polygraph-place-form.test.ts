import { describe, expect, it } from 'vitest';
import {
  changedPlaceFields,
  createPlaceBody,
  placeProblem,
  placeProblems,
  placeValues,
  rebasePlaceValues,
  type PlaceField,
  type PlaceProblem,
} from '@/lib/polygraph-place-form';
import { createPolygraphLocationSchema } from '@/lib/schemas/polygraph-location';

const valid = placeValues({
  name: 'Офіс',
  city: 'Київ',
  address: 'вул. Тестова, 1',
  directions: null,
});

describe('place form rules mirror the server schema [POLY-02, D250]', () => {
  it.each<[PlaceField, string, PlaceProblem | null]>([
    ['name', '', 'required'],
    ['name', '   ', 'required'],
    ['name', 'н'.repeat(100), null],
    ['name', 'н'.repeat(101), 'tooLong'],
    ['name', '😀'.repeat(100), null],
    ['city', 'м'.repeat(101), 'tooLong'],
    ['city', 'Ки\u200bїв', 'invalid'],
    ['address', 'а'.repeat(200), null],
    ['address', 'а'.repeat(201), 'tooLong'],
    ['directions', '', null],
    ['directions', 'Вхід\nз двору', null],
    ['directions', 'д'.repeat(501), 'tooLong'],
    ['directions', 'Вхід\u200b', 'invalid'],
  ])('%s %j', (field, value, problem) => {
    expect(placeProblem(field, value)).toBe(problem);
    expect(
      createPolygraphLocationSchema.safeParse({
        ...createPlaceBody(valid),
        [field]: value,
      }).success,
    ).toBe(problem === null);
  });

  it('reports every bad field at once', () => {
    expect(placeProblems(placeValues(null))).toEqual({
      name: 'required',
      city: 'required',
      address: 'required',
    });
    expect(placeProblems(valid)).toEqual({});
  });

  it('sends only what differs after normalisation and can clear the directions', () => {
    const base = { ...valid, directions: 'Другий поверх' };
    expect(changedPlaceFields(base, { ...base, name: '  Офіс ' })).toEqual({});
    expect(
      changedPlaceFields(base, { ...base, city: 'Львів', directions: ' ' }),
    ).toEqual({ city: 'Львів', directions: null });
  });

  it('rebases untouched fields on the fresh row and keeps the typed ones', () => {
    const fresh = { ...valid, name: 'Новий офіс', city: 'Львів' };
    expect(
      rebasePlaceValues(valid, { ...valid, city: 'Одеса' }, fresh),
    ).toEqual({ ...fresh, city: 'Одеса' });
  });
});
