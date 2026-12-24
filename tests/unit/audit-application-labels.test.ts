import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import messages from '@/messages/uk.json';

const SERVICES = join(process.cwd(), 'server', 'services');
const ACTION = /action:\s*'(application\.[a-z_]+)'/g;
const labels: Record<string, string> =
  messages.settings.audit.actions.application;

function writtenApplicationActions(): string[] {
  const found = new Set<string>();
  for (const file of readdirSync(SERVICES, {
    recursive: true,
    encoding: 'utf8',
  }).filter((f) => f.endsWith('.ts')))
    for (const [, code] of readFileSync(join(SERVICES, file), 'utf8').matchAll(
      ACTION,
    ))
      found.add(code!);
  return [...found].sort();
}

const awaitingWriter = [
  'application.candidate_email_marked_sent',
  'application.candidate_email_resent',
];

describe('audit viewer labels for application actions [AUD, STORY-CAND-03-1]', () => {
  const written = writtenApplicationActions();

  it('the services write the actions this suite expects, so the scan cannot go blind', () => {
    expect(written).toEqual([
      'application.created',
      'application.interview_details_updated',
      'application.interview_updated',
      'application.no_show',
      'application.owner_reassigned',
      'application.reschedule_answered',
      'application.reschedule_requested',
      'application.stage_changed',
      'application.team_lead_changed',
      'application.tl_accepted',
      'application.vacancy_changed',
    ]);
  });

  it.each([...written, ...awaitingWriter])(
    '%s has a Ukrainian label, not «Інша дія»',
    (code) => {
      expect(labels[code.slice('application.'.length)]).toMatch(
        /\p{Script=Cyrillic}/u,
      );
    },
  );

  it('has no label for an action nothing writes', () => {
    expect(Object.keys(labels).sort()).toEqual(
      [...written, ...awaitingWriter]
        .sort()
        .map((code) => code.slice('application.'.length)),
    );
    expect(written.filter((code) => awaitingWriter.includes(code))).toEqual([]);
  });

  it('labels the application entity type', () => {
    expect(messages.settings.audit.entityTypes.application).toBe('Кандидатура');
  });
});
