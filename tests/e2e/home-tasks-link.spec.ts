import { randomUUID } from 'node:crypto';
import { expect, test } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { demoVacancyId } from '../../server/db/seed/vacancies';
import { MUTATION_HEADERS, sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';

const HEAD = 'head.recruiter.gambling@demo';
const FIRST = demoVacancyId('vasyl-facebook-senior');
const SECOND = demoVacancyId('taras-facebook');
const NAME = 'Орест Тасківський';

const mutation = () => ({
  ...MUTATION_HEADERS,
  'idempotency-key': randomUUID(),
});

test.use({ storageState: sessionFile(HEAD) });

test('a task link with ?app= opens a candidate with two applications on the right one [UI-01, D196]', async ({
  page,
}) => {
  const verticals = (await (
    await page.request.get('/api/v1/verticals')
  ).json()) as { items: { id: string; name: string }[] };
  const created = await page.request.post('/api/v1/candidates', {
    headers: mutation(),
    data: {
      verticalId: verticals.items.find((item) => item.name === 'Гемблінг')!.id,
      fullName: NAME,
      sourceChannel: 'DJINNI',
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const candidateId = ((await created.json()) as { id: string }).id;
  const add = async (vacancyId: string) => {
    const response = await page.request.post('/api/v1/applications', {
      headers: mutation(),
      data: { candidateId, vacancyId },
    });
    expect(response.status(), await response.text()).toBe(201);
    return ((await response.json()) as { id: string }).id;
  };
  try {
    const first = await add(FIRST);
    const withdrawn = await page.request.post(
      `/api/v1/applications/${first}/withdraw`,
      { headers: mutation(), data: { expectedVersion: 1 } },
    );
    expect(withdrawn.status(), await withdrawn.text()).toBe(200);
    const second = await add(SECOND);
    const selector = page.getByLabel(messages.candidates.card.application);
    await openHydrated(page, `/candidates/${candidateId}?app=${first}`);
    await expect(selector).toHaveValue(first);
    await openHydrated(page, `/candidates/${candidateId}?app=${second}`);
    await expect(selector).toHaveValue(second);
  } finally {
    const card = (await (
      await page.request.get(`/api/v1/candidates/${candidateId}`)
    ).json()) as { version: number; applications: { id: string }[] };
    for (const { id } of card.applications)
      await page.request.post(`/api/v1/applications/${id}/withdraw`, {
        headers: mutation(),
        data: { expectedVersion: 1 },
      });
    const fresh = (await (
      await page.request.get(`/api/v1/candidates/${candidateId}`)
    ).json()) as { version: number };
    await page.request.post(`/api/v1/candidates/${candidateId}/delete`, {
      headers: mutation(),
      data: {
        expectedVersion: fresh.version,
        reason: 'Прибирання після тесту',
      },
    });
  }
});
