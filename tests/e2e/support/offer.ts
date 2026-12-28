import { expect, type APIRequestContext } from '@playwright/test';
import {
  DEFAULT_OFFER_BODY,
  DEFAULT_OFFER_SIGNER_TITLE,
} from '../../../lib/offer-template-default';
import { offerViewSchema } from '../../../lib/schemas/offer-read';
import { kyivDate } from '../../../lib/kyiv-date';
import { withOwner } from '../../support/vacancy-request-db';
import { as, write } from './pipeline';

export async function ensureTemplate() {
  return withOwner(async (sql) => {
    const [row] = await sql<{ id: string }[]>`
      insert into app.offer_template
        (name, body, company_name, signer_title, is_active, created_by, updated_by)
      select 'Шаблон для перевірки', ${sql.json(DEFAULT_OFFER_BODY)}, '',
        ${DEFAULT_OFFER_SIGNER_TITLE}, true, u.id, u.id
      from app.app_user u
      where u.email = 'admin@demo'
        and not exists (select 1 from app.offer_template where is_active)
      returning id`;
    return row?.id ?? null;
  });
}

export async function removeOfferData(
  applicationId: string | undefined,
  templateId: string | null,
) {
  await withOwner(async (sql) => {
    if (applicationId)
      await sql`delete from app.offer where application_id = ${applicationId}`;
    if (templateId)
      await sql`delete from app.offer_template where id = ${templateId}`;
  });
}

async function read(api: APIRequestContext, applicationId: string) {
  const response = await api.get(`/api/v1/applications/${applicationId}/offer`);
  expect(response.status(), await response.text()).toBe(200);
  return offerViewSchema.parse(await response.json());
}

async function post(
  api: APIRequestContext,
  applicationId: string,
  path: string,
  body: object,
) {
  const view = await read(api, applicationId);
  const response = await write(
    api,
    `/applications/${applicationId}/offer/${path}`,
    { expectedVersion: view.applicationVersion, ...body },
  );
  expect(response.status(), await response.text()).toBe(200);
}

const latestId = async (api: APIRequestContext, applicationId: string) =>
  (await read(api, applicationId)).versions[0]!.id;

export async function stepOffer(
  applicationId: string,
  upTo: 'draft' | 'letter',
) {
  const api = await as('head.hr@demo');
  await post(api, applicationId, 'versions', {
    terms: {
      amountMinor: '300000',
      currency: 'USD',
      grossNet: 'NET',
      period: 'MONTH',
      startDate: '2099-03-01',
      probationDays: 90,
    },
  });
  if (upTo === 'letter')
    await post(api, applicationId, 'letter', {
      offerId: await latestId(api, applicationId),
      letterDate: kyivDate(new Date()),
    });
  await api.dispose();
}

export async function sendOffer(applicationId: string) {
  const api = await as('head.hr@demo');
  await post(api, applicationId, 'sent', {
    offerId: await latestId(api, applicationId),
  });
  await api.dispose();
}

export async function formAndSendOffer(applicationId: string) {
  const api = await as('head.hr@demo');
  await post(api, applicationId, 'letter', {
    offerId: await latestId(api, applicationId),
    letterDate: kyivDate(new Date()),
  });
  await api.dispose();
  await sendOffer(applicationId);
}
