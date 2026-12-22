import { describe, expect, it } from 'vitest';
import { assessRealtimeDrift } from '../../../scripts/realtime-drift-check';

const healthy = {
  trigger: { enabled: 'O', type: 5 },
  rlsEnabled: true,
  policies: [
    { name: 'change_feed_receive', cmd: 'SELECT', roles: ['authenticated'] },
  ],
};

describe('hosted Realtime drift assessment [DG-11]', () => {
  it('accepts the trigger and the single SELECT policy', () => {
    expect(assessRealtimeDrift(healthy)).toEqual([]);
  });

  it.each([
    ['a missing trigger', { ...healthy, trigger: null }, 'trigger'],
    [
      'a disabled trigger',
      { ...healthy, trigger: { enabled: 'D', type: 5 } },
      'trigger',
    ],
    [
      'a statement-level trigger',
      { ...healthy, trigger: { enabled: 'O', type: 4 } },
      'trigger',
    ],
    [
      'a BEFORE trigger',
      { ...healthy, trigger: { enabled: 'O', type: 7 } },
      'trigger',
    ],
    [
      'a trigger that also fires on update',
      { ...healthy, trigger: { enabled: 'O', type: 21 } },
      'trigger',
    ],
    ['row security off', { ...healthy, rlsEnabled: false }, 'row security'],
    ['a missing table', { ...healthy, rlsEnabled: null }, 'row security'],
    ['a missing policy', { ...healthy, policies: [] }, 'change_feed_receive'],
    [
      'a policy for anon',
      {
        ...healthy,
        policies: [
          { name: 'change_feed_receive', cmd: 'SELECT', roles: ['anon'] },
        ],
      },
      'change_feed_receive',
    ],
    [
      'a client write policy',
      {
        ...healthy,
        policies: [
          ...healthy.policies,
          { name: 'allow_send', cmd: 'INSERT', roles: ['authenticated'] },
        ],
      },
      'unexpected',
    ],
  ])('fails on %s', (_name, state, part) => {
    expect(assessRealtimeDrift(state).join()).toContain(part);
  });

  it('refuses a malformed state', () => {
    expect(() => assessRealtimeDrift({})).toThrow('shape is invalid');
  });
});
