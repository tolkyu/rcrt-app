import { expect, test } from '@playwright/test';
import { kyivDate } from '../../lib/kyiv-date';
import { offerViewSchema } from '../../lib/schemas/offer-read';
import messages from '../../messages/uk.json' with { type: 'json' };
import { sessionFile } from '../support/e2e-session';
import {
  ensureTemplate,
  removeOfferData,
  sendOffer,
  stepOffer,
} from './support/offer';
import {
  addPolygraphAttempt,
  advance,
  candidateName,
  cleanup,
  openCard,
  placeLate,
  seedApplication,
  write,
  type Seeded,
} from './support/pipeline';

const OWNER = 'recruiter1.gambling@demo';
const copy = messages.applications.probation;
let seeded: Seeded | null = null;
let template: string | null = null;

test.use({ storageState: sessionFile('hr@demo') });

test.afterEach(async () => {
  await cleanup(seeded);
  await removeOfferData(seeded?.applicationId, template);
  seeded = null;
  template = null;
});

test('validates the first day and records a no-show [PROB-01]', async ({
  page,
}, info) => {
  test.setTimeout(180_000);
  const name = candidateName(info, 'перший робочий день');
  template = await ensureTemplate();
  seeded = await seedApplication(OWNER, name);
  const { applicationId } = seeded;
  await advance(OWNER, applicationId, 'SUBMITTED_TO_TL');
  await placeLate(applicationId, 'OFFER');
  await addPolygraphAttempt(applicationId);
  await stepOffer(applicationId, 'letter');
  await sendOffer(applicationId);

  const offerResponse = await page.request.get(
    `/api/v1/applications/${applicationId}/offer`,
  );
  expect(offerResponse.status(), await offerResponse.text()).toBe(200);
  const offer = offerViewSchema.parse(await offerResponse.json());
  const today = kyivDate(new Date());
  const accepted = await write(
    page.request,
    `/applications/${applicationId}/offer/accept`,
    {
      expectedVersion: offer.applicationVersion,
      offerId: offer.versions[0]!.id,
      confirmedStartDate: today,
    },
  );
  expect(accepted.status(), await accepted.text()).toBe(200);

  await openCard(page, seeded, name);
  const panel = page.getByRole('region', {
    name: messages.candidates.stages.PROBATION,
    exact: true,
  });
  await panel
    .getByRole('button', { name: copy.actions.confirmFirstDay, exact: true })
    .click();
  const firstDay = page.getByRole('dialog', {
    name: copy.actions.confirmFirstDay,
    exact: true,
  });
  const date = firstDay.getByLabel(copy.fields.firstDay);
  await expect(date).toHaveValue(today);
  await date.fill('2099-03-01');
  await firstDay
    .getByRole('button', { name: copy.actions.confirmFirstDay, exact: true })
    .click();
  await expect(firstDay.getByText(copy.errors.dateInFuture)).toBeVisible();
  await firstDay
    .getByRole('button', { name: messages.common.cancel, exact: true })
    .click();

  await panel
    .getByRole('button', { name: copy.actions.noShow, exact: true })
    .click();
  const noShow = page.getByRole('dialog', {
    name: copy.actions.noShow,
    exact: true,
  });
  await expect(noShow.getByText(copy.noShowConsequence)).toBeVisible();
  await noShow
    .getByRole('button', { name: copy.actions.noShow, exact: true })
    .click();
  await expect(noShow).toHaveCount(0);
  await expect(panel.getByRole('status')).toHaveText(copy.actions.noShow);
  const closed = await page.request.get(
    `/api/v1/applications/${applicationId}`,
  );
  expect(closed.status(), await closed.text()).toBe(200);
  expect(await closed.json()).toMatchObject({ stage: 'REJECTED' });
});
