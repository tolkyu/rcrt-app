import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import messages from '@/messages/uk.json';

const SERVICES = join(process.cwd(), 'server', 'services');
const ACTION = /action:\s*'(candidate\.[a-z_]+)'/g;
const labels: Record<string, string> =
  messages.settings.audit.actions.candidate;

function writtenCandidateActions(): string[] {
  const found = new Set<string>();
  for (const file of readdirSync(SERVICES).filter((f) => f.endsWith('.ts')))
    for (const [, code] of readFileSync(join(SERVICES, file), 'utf8').matchAll(
      ACTION,
    ))
      found.add(code!);
  return [...found].sort();
}

describe('audit viewer labels for candidate actions [AUD, STORY-CAND-01-1]', () => {
  const written = writtenCandidateActions();

  it('the services write the actions this suite expects, so the scan cannot go blind', () => {
    expect(written).toEqual([
      'candidate.created',
      'candidate.deleted',
      'candidate.duplicate_blocked',
      'candidate.duplicate_capped',
      'candidate.file_rejected',
      'candidate.file_removed',
      'candidate.file_uploaded',
      'candidate.file_url_issued',
      'candidate.flag_cleared',
      'candidate.flag_set',
      'candidate.merged',
      'candidate.photo_removed',
      'candidate.photo_set',
      'candidate.photo_url_limited',
      'candidate.updated',
      'candidate.vertical_transferred',
    ]);
  });

  it.each(written)('%s has a Ukrainian label, not «Інша дія»', (code) => {
    expect(labels[code.slice('candidate.'.length)]).toMatch(
      /\p{Script=Cyrillic}/u,
    );
  });

  it('has no label for an action nothing writes', () => {
    expect(Object.keys(labels).sort()).toEqual(
      written.map((code) => code.slice('candidate.'.length)),
    );
  });

  it('labels the candidate entity type', () => {
    expect(messages.settings.audit.entityTypes.candidate).toBe('Кандидат');
  });
});
