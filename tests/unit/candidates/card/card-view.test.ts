import { describe, expect, it } from 'vitest';
import {
  APPLICATION_STAGES,
  ACTIVE_APPLICATION_STAGES,
} from '@/lib/candidate-options';
import {
  focusedStep,
  mailtoHref,
  probationProgress,
  safeWebUrl,
  selectApplication,
  STEPPER_STAGES,
  stepperSteps,
  telegramHref,
  telHref,
} from '@/lib/candidate-card-view';

const first = { id: '11111111-1111-4111-8111-111111111111', label: 'first' };
const second = { id: 'abcdefab-abcd-4abc-8abc-abcdefabcdef', label: 'second' };
const visible = [first, second];

describe('visible application selection', () => {
  it.each([
    null,
    undefined,
    '',
    'hidden',
    '22222222-2222-4222-8222-222222222222',
    [],
    [second.id, second.id],
    [first.id, second.id],
    `%${second.id}`,
  ])('falls back without echoing invalid selection %j', (requested) => {
    expect(selectApplication(visible, requested)).toBe(first);
  });
  it('normalizes a single visible UUID and preserves the original object', () => {
    expect(selectApplication(visible, second.id.toUpperCase())).toBe(second);
    expect(selectApplication(visible, [second.id])).toBe(second);
  });
  it('falls back when supplied visible IDs are ambiguous', () => {
    expect(
      selectApplication(
        [first, second, { ...second, id: second.id.toUpperCase() }],
        second.id,
      ),
    ).toBe(first);
  });
  it('does not manufacture an application or mutate the supplied list', () => {
    expect(selectApplication([], second.id)).toBeUndefined();
    selectApplication(Object.freeze(visible), second.id);
    expect(visible).toEqual([first, second]);
  });
});

describe('supplied stepper facts', () => {
  it.each([...ACTIVE_APPLICATION_STAGES, 'PROBATION_PASSED'] as const)(
    'marks the current stage %s without dates or actors',
    (stage) => {
      const steps = stepperSteps({ stage, reachedStage: stage });
      const index = STEPPER_STAGES.indexOf(stage);
      expect(steps).toEqual(
        STEPPER_STAGES.map((item, i) => ({
          stage: item,
          state: i < index ? 'done' : i === index ? 'current' : 'upcoming',
        })),
      );
      expect(focusedStep(steps)).toBe(index);
    },
  );
  it.each(['REJECTED', 'WITHDRAWN', 'PROBATION_FAILED'] as const)(
    'marks only the supplied reached stage when %s',
    (stage) => {
      const steps = stepperSteps({ stage, reachedStage: 'POLYGRAPH' });
      expect(steps.map((step) => step.state)).toEqual([
        'done',
        'done',
        'done',
        'done',
        'closed',
        'skipped',
        'skipped',
        'skipped',
      ]);
      expect(focusedStep(steps)).toBe(4);
    },
  );
  it.each(['REJECTED', 'WITHDRAWN', 'PROBATION_FAILED'] as const)(
    'does not infer a first milestone from terminal reachedStage %s',
    (stage) => {
      const steps = stepperSteps({ stage, reachedStage: stage });
      expect(steps.every((step) => step.state === 'skipped')).toBe(true);
      expect(focusedStep(steps)).toBeUndefined();
    },
  );
  it('uses the actual current stage rather than a later reached stage', () => {
    expect(
      focusedStep(stepperSteps({ stage: 'IN_WORK', reachedStage: 'OFFER' })),
    ).toBe(1);
    expect(focusedStep([])).toBeUndefined();
  });
  it.each(APPLICATION_STAGES)(
    'exposes probation only when supplied at PROBATION: %s',
    (stage) => {
      const probation = {
        day: 35,
        length: 90,
        daysLeft: 55,
        phase: 'RUNNING' as const,
      };
      expect(probationProgress({ stage, probation })).toBe(
        stage === 'PROBATION' ? probation : undefined,
      );
      expect(probationProgress({ stage })).toBeUndefined();
    },
  );
});

describe('contact hrefs', () => {
  it('uses the declarative DOM environment and safe URL serialization', () => {
    const link = document.createElement('a');
    link.href = safeWebUrl(' https://example.org/a?q=1#section ') ?? '';
    expect(link.protocol).toBe('https:');
    expect(link.hostname).toBe('example.org');
    expect(safeWebUrl('http://example.org')).toBe('http://example.org/');
  });
  it.each([
    'javascript:alert(1)',
    'data:text/html,hello',
    'file:///etc/passwd',
    '//example.org',
    '/relative',
    'https://user:pass@example.org',
    'https://user@example.org',
    'https://exam\nple.org',
    'https://example.org/%0d%0aBcc:x',
    'https://example.org/\u007f',
    'not a URL',
  ])('rejects unsafe web input %j', (raw) => {
    expect(safeWebUrl(raw)).toBeNull();
  });
  it('encodes recipient query, fragment and header delimiters', () => {
    expect(mailtoHref('person+tag@example.org')).toBe(
      'mailto:person%2Btag%40example.org',
    );
    expect(mailtoHref('who?subject=evil#part@example.org')).toBe(
      'mailto:who%3Fsubject%3Devil%23part%40example.org',
    );
    const link = document.createElement('a');
    link.href = mailtoHref('who?subject=evil#part@example.org') ?? '';
    expect(link.search).toBe('');
    expect(link.hash).toBe('');
  });
  it.each([
    'a@example.org,b@example.org',
    'a@example.org;Bcc:x@example.org',
    'a@example.org\r\nBcc:x@example.org',
    'a%0d%0a@example.org',
    'mailto:a@example.org',
    'not-an-email',
  ])('rejects invalid/header mail input %j', (raw) => {
    expect(mailtoHref(raw)).toBeNull();
  });
  it('normalizes only phone formatting characters', () => {
    expect(telHref(' +380 (67) 123-45-67 ')).toBe('tel:+380671234567');
    expect(telHref('12345')).toBe('tel:12345');
  });
  it.each([
    'call +380671234567',
    'javascript:123456789',
    'tel:+380671234567',
    '12345;ext=9',
    '12345?x=1',
    '12345\n',
    '12+34567',
    '1234',
    '1234567890123456',
    '１２３４５',
    '12345%0a',
  ])('rejects hostile phone rather than stripping it %j', (raw) => {
    expect(telHref(raw)).toBeNull();
  });
  it('builds only a Telegram username link', () => {
    expect(telegramHref('@valid_user')).toBe('https://t.me/valid_user');
  });
  it.each([
    'https://t.me/user',
    '@user?x=1',
    '@valid_user\n',
    'tiny',
    '@valid/user',
    '@1invalid',
  ])('rejects invalid Telegram input %j', (raw) => {
    expect(telegramHref(raw)).toBeNull();
  });
});
