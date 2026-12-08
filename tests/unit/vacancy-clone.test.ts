import { describe, expect, it } from 'vitest';
import type { RichTextDoc } from '../../lib/schemas/rich-text';
import {
  cloneFields,
  type CloneSource,
} from '../../server/domain/vacancy-clone';

const doc: RichTextDoc = {
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Опис' }] }],
};

const source: CloneSource = {
  title: 'Медіабаєр — Facebook',
  position: { id: '11111111-1111-4111-8111-111111111111' },
  headcount: 3,
  seniority: 'Мідл',
  workFormat: 'HYBRID',
  employmentType: 'Повна зайнятість',
  location: 'Київ',
  salaryMinMinor: '300000',
  salaryMaxMinor: '500000',
  salaryCurrency: 'USD',
  probationDays: 60,
  descriptionDoc: doc,
  requirementsDoc: null,
};

describe('cloneFields [VAC-05, D154]', () => {
  it('copies exactly the D154 field set and nothing else', () => {
    const fields = cloneFields(source, true);
    expect(Object.keys(fields).sort()).toEqual(
      [
        'title',
        'positionId',
        'teamLeadId',
        'recruiterInitiated',
        'status',
        'headcount',
        'seniority',
        'workFormat',
        'employmentType',
        'location',
        'salaryMinMinor',
        'salaryMaxMinor',
        'salaryCurrency',
        'priorityFlag',
        'probationDays',
        'source',
        'descriptionDoc',
        'requirementsDoc',
        'openedAt',
      ].sort(),
    );
    expect(fields).toMatchObject({
      title: source.title,
      positionId: source.position?.id,
      headcount: 3,
      seniority: 'Мідл',
      workFormat: 'HYBRID',
      employmentType: 'Повна зайнятість',
      location: 'Київ',
      salaryMinMinor: 300000n,
      salaryMaxMinor: 500000n,
      salaryCurrency: 'USD',
      probationDays: 60,
      descriptionDoc: doc,
      requirementsDoc: null,
    });
  });

  it('resets what D154 does not copy: draft status, normal urgency, no Team Lead, no dates', () => {
    expect(cloneFields(source, true)).toMatchObject({
      status: 'DRAFT',
      priorityFlag: 'NORMAL',
      teamLeadId: null,
      recruiterInitiated: true,
      openedAt: null,
      source: 'APP',
    });
  });

  it('keeps the default probation length for a caller who may not set it', () => {
    expect(cloneFields(source, false).probationDays).toBe(90);
    expect(
      cloneFields({ ...source, probationDays: 90 }, false).probationDays,
    ).toBe(90);
  });

  it('keeps empty optional fields empty', () => {
    expect(
      cloneFields(
        {
          ...source,
          position: null,
          seniority: null,
          workFormat: null,
          employmentType: null,
          location: null,
          salaryMinMinor: null,
          salaryMaxMinor: null,
          salaryCurrency: null,
          descriptionDoc: null,
        },
        true,
      ),
    ).toMatchObject({
      positionId: null,
      salaryMinMinor: null,
      salaryMaxMinor: null,
      salaryCurrency: null,
      descriptionDoc: null,
    });
  });
});
