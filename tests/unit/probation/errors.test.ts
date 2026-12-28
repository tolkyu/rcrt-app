import { describe, expect, it } from 'vitest';
import {
  PROBATION_CONFLICT_CODES,
  PROBATION_FIELD_CODES,
  type ProbationFieldCode,
} from '@/lib/probation-errors';
import { mapError } from '@/server/http/map-error';
import { probationError } from '@/server/http/probation-errors';

const requestId = '00000000-0000-4000-8000-000000000000';

describe('probation error codes [PROB-01..05, ADR-030 §4.1]', () => {
  it.each(PROBATION_CONFLICT_CODES)('%s answers 409', async (code) => {
    const response = mapError(probationError(code), requestId)!;
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({ code });
  });

  it.each(Object.keys(PROBATION_FIELD_CODES) as ProbationFieldCode[])(
    '%s answers 400 on its field',
    async (code) => {
      const response = mapError(probationError(code), requestId)!;
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        code,
        errors: [{ path: PROBATION_FIELD_CODES[code], code }],
      });
    },
  );
});
