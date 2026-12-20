import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-client';
import {
  checkCandidateFile,
  classifyCvFailure,
  CvUploadError,
} from '@/lib/candidate-cv';
import { CV_MAX_BYTES } from '@/lib/file-content';

const refused = (status: number, ...codes: string[]) =>
  new ApiError(
    status,
    'X',
    codes.map((code) => ({ path: 'file', code })),
  );

describe('CV upload failures [STORY-CAND-01-3]', () => {
  it('checks the extension and the size before any request', () => {
    expect(
      checkCandidateFile('cv', { name: 'a.PDF', size: CV_MAX_BYTES }),
    ).toBeNull();
    expect(checkCandidateFile('cv', { name: 'a.docx', size: 1 })).toBeNull();
    expect(checkCandidateFile('cv', { name: 'a.exe', size: 1 })).toBe(
      'typeNotAllowed',
    );
    expect(checkCandidateFile('cv', { name: 'a', size: 1 })).toBe(
      'typeNotAllowed',
    );
    expect(
      checkCandidateFile('cv', { name: 'a.pdf', size: CV_MAX_BYTES + 1 }),
    ).toBe('tooLarge');
  });

  it.each([
    [refused(400, 'macro_enabled'), 'macroEnabled'],
    [refused(400, 'too_large'), 'tooLarge'],
    [refused(400, 'type_not_allowed'), 'typeNotAllowed'],
    [refused(400, 'mime_mismatch'), 'contentMismatch'],
    [refused(400), 'failed'],
    [refused(403), 'forbidden'],
    [refused(404), 'gone'],
    [refused(429), 'rateLimited'],
    [refused(503), 'unavailable'],
    [refused(500), 'failed'],
    [new TypeError('Failed to fetch'), 'network'],
    [new CvUploadError('oneFile'), 'oneFile'],
    [new Error('boom'), 'failed'],
  ])('classifies %#', (error, expected) => {
    expect(classifyCvFailure(error)).toBe(expected);
  });
});
