import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { ROUTING_CONFLICT_TEXT } from '@/lib/routing-errors';
import messages from '@/messages/uk.json';
import { EVENT_PAYLOADS } from '@/server/events';

const id = () => randomUUID();

describe('routing event payloads [ROUTE-03, ROUTE-09, ROUTE-11, ADR-026 §8]', () => {
  const routed = () => ({
    fromTeamLeadId: id(),
    toTeamLeadId: id(),
    mode: 'AUTO',
  });

  it('accepts the documented payloads', () => {
    expect(() =>
      EVENT_PAYLOADS['application.routed'].parse(routed()),
    ).not.toThrow();
    expect(EVENT_PAYLOADS['application.screening_carried'].parse({})).toEqual(
      {},
    );
    for (const side of ['FROM', 'TO'])
      expect(EVENT_PAYLOADS['application.reactivated'].parse({ side })).toEqual(
        { side },
      );
    for (const payload of [
      { from: null, to: 0 },
      { from: 99, to: null },
    ])
      expect(
        EVENT_PAYLOADS['vacancy.priority_override_changed'].parse(payload),
      ).toEqual(payload);
    expect(
      EVENT_PAYLOADS['vertical.auto_routing_changed'].parse({ enabled: false }),
    ).toEqual({ enabled: false });
  });

  it.each(['vacancyId', 'applicationId', 'fromVacancyId'])(
    'never carries %s of the other side in a routed event',
    (key) => {
      expect(
        EVENT_PAYLOADS['application.routed'].safeParse({
          ...routed(),
          [key]: id(),
        }).success,
      ).toBe(false);
    },
  );

  it.each([
    ['application.screening_carried', { summary: 'Підсумок' }],
    ['application.reactivated', { side: 'BOTH' }],
    ['vacancy.priority_override_changed', { from: 1, to: 1 }],
    ['vacancy.priority_override_changed', { from: null, to: 100 }],
    ['vacancy.priority_override_changed', { from: -1, to: null }],
    ['vertical.auto_routing_changed', {}],
  ] as const)('refuses %s %o', (type, payload) => {
    expect(EVENT_PAYLOADS[type].safeParse(payload).success).toBe(false);
  });
});

describe('routing error texts [D221]', () => {
  it('has a Ukrainian text for every mapped conflict', () => {
    const texts: Record<string, string> = messages.applications.routing;
    expect(Object.keys(texts).sort()).toEqual(
      Object.values(ROUTING_CONFLICT_TEXT).sort(),
    );
    for (const text of Object.values(texts))
      expect(text).toMatch(/\p{Script=Cyrillic}/u);
    expect(texts.rejectedRecently).toContain('{date}');
  });
});
