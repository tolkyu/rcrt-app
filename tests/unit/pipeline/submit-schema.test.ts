import { describe, expect, it } from 'vitest';
import {
  APPLICATION_SCREENING_TEXT_MAX,
  APPLICATION_TL_SUMMARY_MAX,
  submitToTeamLeadSchema,
} from '../../../lib/schemas/application';

const body = (notes: string, summary: string) => ({
  expectedVersion: 1,
  screeningNotes: notes,
  tlSummary: summary,
});

describe('submit-to-tl text limits [D196 item 8]', () => {
  it('keeps notes at 2000 and the Team Lead summary at 500', () => {
    expect(APPLICATION_SCREENING_TEXT_MAX).toBe(2000);
    expect(APPLICATION_TL_SUMMARY_MAX).toBe(500);
  });

  it.each([
    ['accepts 2000 notes and a 500 summary', 2000, 500, true],
    ['refuses 2001 notes', 2001, 500, false],
    ['refuses a 501 summary', 2000, 501, false],
  ] as const)('%s', (_name, notes, summary, ok) => {
    expect(
      submitToTeamLeadSchema.safeParse(
        body('я'.repeat(notes), 'я'.repeat(summary)),
      ).success,
    ).toBe(ok);
  });
});
