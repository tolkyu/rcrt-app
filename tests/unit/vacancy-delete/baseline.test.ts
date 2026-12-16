import { describe, expect, it } from 'vitest';
import {
  matchesDeleteBaseline,
  sealDeleteBaseline,
  type BaselineApplication,
} from '@/server/security/vacancy-delete-baseline';

const secret = 'baseline-test-secret';
const binding = { actorId: 'actor', vacancyId: 'vacancy' };
const row = (
  id: string,
  overrides: Partial<BaselineApplication> = {},
): BaselineApplication => ({
  id,
  version: 1,
  candidateId: `candidate-${id}`,
  ownerId: 'owner',
  stage: 'NEW',
  maxStageReached: 1,
  ...overrides,
});
const stored = [row('a'), row('b')];
const token = sealDeleteBaseline(stored, binding, secret);

describe('delete baseline [ARCH-03, D164]', () => {
  it('matches the same applications in any order', () => {
    expect(
      matchesDeleteBaseline(token, [row('b'), row('a')], binding, secret),
    ).toBe(true);
  });

  it.each<[string, BaselineApplication[]]>([
    ['appeared', [...stored, row('c')]],
    ['disappeared', [row('a')]],
    ['replaced', [row('a'), row('c')]],
    ['version', [row('a'), row('b', { version: 2 })]],
    ['candidate', [row('a'), row('b', { candidateId: 'other' })]],
    ['owner', [row('a'), row('b', { ownerId: 'other' })]],
    ['stage', [row('a'), row('b', { stage: 'REJECTED' })]],
    ['history', [row('a'), row('b', { maxStageReached: 4 })]],
  ])('refuses a change: %s', (_name, current) => {
    expect(matchesDeleteBaseline(token, current, binding, secret)).toBe(false);
  });

  it.each([
    { binding: { ...binding, actorId: 'other' }, secret },
    { binding: { ...binding, vacancyId: 'other' }, secret },
    { binding, secret: 'other-secret' },
  ])('refuses a token of another actor, vacancy or secret', (other) => {
    expect(
      matchesDeleteBaseline(token, stored, other.binding, other.secret),
    ).toBe(false);
  });

  it.each([
    '',
    'forged',
    `${token}A`,
    `${token.startsWith('A') ? 'B' : 'A'}${token.slice(1)}`,
  ])('refuses the malformed or tampered token %j', (value) => {
    expect(matchesDeleteBaseline(value, stored, binding, secret)).toBe(false);
  });

  it('keeps one length and never repeats a token', () => {
    const empty = sealDeleteBaseline([], binding, secret);
    expect(empty).toHaveLength(token.length);
    expect(sealDeleteBaseline(stored, binding, secret)).not.toBe(token);
  });
});
