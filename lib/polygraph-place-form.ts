import {
  POLYGRAPH_ADDRESS_MAX,
  POLYGRAPH_CITY_MAX,
  POLYGRAPH_DIRECTIONS_MAX,
  POLYGRAPH_PLACE_NAME_MAX,
} from './polygraph-options';
import { normalizePositionName } from './position-name';
import { reasonLength } from './reason-length';
import { hasOnlyReasonChars, normalizeReason } from './reason-text';
import { serverTextLength } from './text-length';
import { hasOnlyVisibleChars } from './visible-text';

export const PLACE_FIELDS = ['name', 'city', 'address', 'directions'] as const;
export type PlaceField = (typeof PLACE_FIELDS)[number];
export type PlaceValues = Readonly<Record<PlaceField, string>>;
export type PlaceProblem = 'required' | 'tooLong' | 'invalid' | 'duplicate';
export type PlaceProblems = Partial<Record<PlaceField, PlaceProblem>>;

export const PLACE_FIELD_MAX: Readonly<Record<PlaceField, number>> = {
  name: POLYGRAPH_PLACE_NAME_MAX,
  city: POLYGRAPH_CITY_MAX,
  address: POLYGRAPH_ADDRESS_MAX,
  directions: POLYGRAPH_DIRECTIONS_MAX,
};

export const placeFieldLength = (field: PlaceField, value: string): number =>
  field === 'directions' ? reasonLength(value) : serverTextLength(value);

const storedValue = (field: PlaceField, value: string): string =>
  field === 'directions'
    ? normalizeReason(value)
    : normalizePositionName(value);

export function placeProblem(
  field: PlaceField,
  value: string,
): PlaceProblem | null {
  const allowed =
    field === 'directions' ? hasOnlyReasonChars : hasOnlyVisibleChars;
  if (!allowed(value)) return 'invalid';
  const length = placeFieldLength(field, value);
  if (length === 0 && field !== 'directions') return 'required';
  return length > PLACE_FIELD_MAX[field] ? 'tooLong' : null;
}

export function placeProblems(values: PlaceValues): PlaceProblems {
  return Object.fromEntries(
    PLACE_FIELDS.flatMap((field) => {
      const problem = placeProblem(field, values[field]);
      return problem ? [[field, problem]] : [];
    }),
  );
}

export function placeValues(
  place: Readonly<Record<PlaceField, string | null>> | null,
): PlaceValues {
  return {
    name: place?.name ?? '',
    city: place?.city ?? '',
    address: place?.address ?? '',
    directions: place?.directions ?? '',
  };
}

export const createPlaceBody = (values: PlaceValues) => ({
  name: storedValue('name', values.name),
  city: storedValue('city', values.city),
  address: storedValue('address', values.address),
  directions: storedValue('directions', values.directions) || null,
});

export function changedPlaceFields(
  base: PlaceValues,
  values: PlaceValues,
): Partial<ReturnType<typeof createPlaceBody>> {
  const next = createPlaceBody(values);
  const before = createPlaceBody(base);
  return Object.fromEntries(
    PLACE_FIELDS.filter((field) => next[field] !== before[field]).map(
      (field) => [field, next[field]],
    ),
  );
}

export function rebasePlaceValues(
  base: PlaceValues,
  values: PlaceValues,
  fresh: PlaceValues,
): PlaceValues {
  return placeValues(
    Object.fromEntries(
      PLACE_FIELDS.map((field) => [
        field,
        values[field] === base[field] ? fresh[field] : values[field],
      ]),
    ) as Record<PlaceField, string>,
  );
}
