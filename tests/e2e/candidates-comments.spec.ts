import { expect, test, type Page } from '@playwright/test';
import messages from '../../messages/uk.json' with { type: 'json' };
import { checkAccessibility } from '../support/accessibility';
import { resetRateLimits } from '../support/candidate-db';
import { sessionFile } from '../support/e2e-session';
import { openHydrated } from '../support/hydration';
import {
  advance,
  candidateName,
  cleanup,
  seedApplication,
  type Seeded,
} from './support/pipeline';

const copy = messages.candidates.comments;
const RECRUITER = 'recruiter1.gambling@demo';
const HEAD = 'head.recruiter.gambling@demo';
const VASYL = 'vasyl.tl@demo';

let seeded: Seeded | null = null;
test.beforeEach(async () => {
  test.setTimeout(120_000);
  await resetRateLimits();
});
test.afterEach(async () => {
  await resetRateLimits();
  await cleanup(seeded);
  seeded = null;
});

async function openComments(page: Page, candidateId: string, mobile: boolean) {
  const response = await openHydrated(page, `/candidates/${candidateId}`);
  expect(response?.status()).toBe(200);
  if (mobile)
    await page
      .getByRole('radio', {
        name: messages.candidates.card.tabs.comments,
        exact: true,
      })
      .click();
  return page.getByRole('region', { name: copy.title, exact: true });
}

test.describe('comments on the card [CAND-04, D178, D227]', () => {
  test.use({ storageState: sessionFile(RECRUITER) });

  test('the author writes and the head recruiter reads with name and role', async ({
    page,
    browser,
    isMobile,
  }, testInfo) => {
    seeded = await seedApplication(RECRUITER, candidateName(testInfo, 'note'));
    const block = await openComments(page, seeded.candidateId, isMobile);
    await expect(block.getByText(copy.empty)).toBeVisible();
    await expect(block.getByText(copy.hintPrivacy)).toBeVisible();

    const posts: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/comments'))
        posts.push(request.url());
    });
    const field = block.getByRole('textbox', { name: copy.field });
    await field.fill('Перший дзвінок відбувся.\nЧекаю на кейси.');
    await field.press('Control+Enter');
    await field.press('Control+Enter');
    const item = block.getByRole('listitem');
    await expect(item).toHaveCount(1);
    await expect(item).toContainText('Чекаю на кейси.');
    await expect(item).toContainText('Рекрутер');
    await expect(item).not.toHaveAttribute('aria-busy', 'true');
    await expect(field).toHaveValue('');
    expect(posts).toHaveLength(1);
    const send = block.getByRole('button', { name: copy.send, exact: true });
    expect((await send.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await checkAccessibility(page, testInfo);

    const head = await browser.newContext({
      storageState: sessionFile(HEAD),
      viewport: page.viewportSize(),
    });
    const other = await head.newPage();
    const read = await openComments(other, seeded.candidateId, isMobile);
    await expect(read.getByRole('listitem')).toContainText('Чекаю на кейси.');
    await expect(read.getByRole('listitem')).toContainText('Рекрутер');
    await head.close();
  });

  test('a Team Lead reads and writes only from «У тімліда»', async ({
    page,
    browser,
    isMobile,
  }, testInfo) => {
    seeded = await seedApplication(RECRUITER, candidateName(testInfo, 'lead'));
    const block = await openComments(page, seeded.candidateId, isMobile);
    await block
      .getByRole('textbox', { name: copy.field })
      .fill('Написано до передачі тімліду.');
    await block.getByRole('button', { name: copy.send, exact: true }).click();
    await expect(block.getByRole('listitem')).toHaveCount(1);

    const lead = await browser.newContext({
      storageState: sessionFile(VASYL),
      viewport: page.viewportSize(),
    });
    const other = await lead.newPage();
    const denied = await other.goto(`/candidates/${seeded.candidateId}`);
    expect(denied?.status()).toBe(404);

    await advance(RECRUITER, seeded.applicationId, 'SUBMITTED_TO_TL');
    const read = await openComments(other, seeded.candidateId, isMobile);
    await expect(read.getByRole('listitem')).toContainText(
      'Написано до передачі тімліду.',
    );
    await read
      .getByRole('textbox', { name: copy.field })
      .fill('Подивився, беру на співбесіду.');
    await read.getByRole('button', { name: copy.send, exact: true }).click();
    await expect(read.getByRole('listitem')).toHaveCount(2);
    await expect(read.getByRole('listitem').last()).toContainText('Тімлід');
    await lead.close();
  });
});
