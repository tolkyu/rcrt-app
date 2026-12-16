import { expect, type Page } from '@playwright/test';
import messages from '../../../messages/uk.json' with { type: 'json' };
import {
  DEMO_CANDIDATES,
  demoCandidateId,
} from '../../../server/db/seed/candidates';
import type { VacancyPoolPage } from '../../../lib/schemas/vacancy-pool';

export const POOL_CANDIDATE = {
  id: demoCandidateId('pool-kateryna'),
  name: 'Катерина Бойко',
};

const SEEDED_IDS = new Set(
  DEMO_CANDIDATES.map((candidate) => demoCandidateId(candidate.key)),
);

export async function openPoolPicker(page: Page) {
  const button = page.getByRole('button', {
    name: messages.vacancies.actions.proposeFromPool,
  });
  await expect
    .poll(() =>
      button.evaluate((element) =>
        Object.keys(element).some((key) => key.startsWith('__reactProps$')),
      ),
    )
    .toBe(true);
  await button.click();
  return page.getByRole('dialog', { name: messages.vacancies.pool.title });
}

export const showSeededPoolOnly = (page: Page) =>
  page.route(/\/pool-candidates$/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as VacancyPoolPage;
    await route.fulfill({
      response,
      json: {
        items: body.items.filter((item) => SEEDED_IDS.has(item.id)),
        nextCursor: null,
      },
    });
  });

export async function requireOwnerChoice(page: Page) {
  const owners: (string | undefined)[] = [];
  await page.route(/\/api\/v1\/applications$/, async (route) => {
    const body = route.request().postDataJSON() as {
      candidateId: string;
      vacancyId: string;
      ownerId?: string;
    };
    owners.push(body.ownerId);
    if (!body.ownerId)
      return route.fulfill({
        status: 400,
        contentType: 'application/problem+json',
        body: JSON.stringify({
          code: 'VALIDATION_FAILED',
          errors: [{ path: 'body.ownerId', code: 'required' }],
        }),
      });
    return route.fulfill({
      status: 201,
      json: {
        id: '00000000-0000-4000-8000-000000000501',
        candidateId: body.candidateId,
        vacancyId: body.vacancyId,
        verticalId: '00000000-0000-4000-8000-000000000502',
        positionId: null,
        stage: 'NEW',
        ownerId: body.ownerId,
        sourcerId: '00000000-0000-4000-8000-000000000503',
        sourceType: 'DIRECT',
        version: 1,
        stageEnteredAt: '2026-11-20T08:00:00.000Z',
        createdAt: '2026-11-20T08:00:00.000Z',
      },
    });
  });
  return owners;
}
