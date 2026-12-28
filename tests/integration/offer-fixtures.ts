import { randomUUID } from 'node:crypto';
import type { connectTestDatabase } from './database';

type Sql = ReturnType<typeof connectTestDatabase>;

export const AT = '2026-11-20T10:00:00.000Z';
export const UNTIL = '2026-11-25T22:00:00.000Z';

export const terms = {
  salary_amount_minor: 250_000,
  salary_currency: 'USD',
  gross_net: 'NET',
  pay_period: 'MONTH',
  start_date: '2026-12-01',
  probation_days: 90,
};

export async function offerFixtures(admin: Sql) {
  const [user] = await admin<{ id: string }[]>`select id from app.app_user
    order by id limit 1`;
  const [vertical] = await admin<{ id: string }[]>`select id from app.vertical
    order by id limit 1`;
  const userId = user!.id;
  const verticalId = vertical!.id;
  const [template] = await admin<
    { id: string }[]
  >`insert into app.offer_template
    (name, body, company_name, signer_title, created_by, updated_by, is_active)
    values (${`Тестовий шаблон ${randomUUID()}`}, '{"type":"doc"}', 'Тест', 'Керівник HR',
      ${userId}, ${userId}, false) returning id`;
  const fileId = randomUUID();
  await admin`insert into app.file_object
    (id, bucket, storage_key, vertical_id, owner_type, owner_id, mime_type,
      size_bytes, status, completed_at)
    values (${fileId}, 'offer', ${`${verticalId}/${fileId}`}, ${verticalId},
      'offer', ${randomUUID()}, 'application/pdf', 1, 'READY', now())`;
  const letter = {
    letter_file_id: fileId,
    template_id: template!.id,
    template_version: 1,
    signer_id: userId,
    signer_name: 'Олена Тестова',
    prepared_by: userId,
    prepared_at: AT,
  };
  const term = {
    letter_date: '2026-11-20',
    validity_days: 5,
    valid_through: '2026-11-25',
    valid_until: UNTIL,
  };
  const sent = { ...letter, ...term, sent_by: userId, sent_at: AT };
  let used = 0;
  const nextApplication = async () => {
    const [row] = await admin<{ id: string }[]>`select id from app.application
      order by id offset ${used++} limit 1`;
    return row!.id;
  };
  const reset = async () => {
    await admin`delete from app.offer`;
    used = 0;
  };
  return { userId, fileId, letter, term, sent, nextApplication, reset };
}
