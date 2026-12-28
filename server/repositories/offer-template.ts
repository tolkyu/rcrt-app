import { and, eq, sql } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { offerTemplate } from '../db/schema';

const templateColumns = {
  id: offerTemplate.id,
  body: offerTemplate.body,
  companyName: offerTemplate.companyName,
  signerTitle: offerTemplate.signerTitle,
  version: offerTemplate.version,
};

type TemplateContent = Pick<
  typeof offerTemplate.$inferInsert,
  'body' | 'companyName' | 'signerTitle'
>;

export async function findActiveOfferTemplate(db: DbExecutor) {
  const [row] = await db
    .select(templateColumns)
    .from(offerTemplate)
    .where(sql`${offerTemplate.isActive}`)
    .limit(1);
  return row ?? null;
}

export async function lockActiveOfferTemplate(db: DbExecutor) {
  const [row] = await db
    .select(templateColumns)
    .from(offerTemplate)
    .where(sql`${offerTemplate.isActive}`)
    .limit(1)
    .for('share');
  return row ?? null;
}

export async function insertOfferTemplate(
  db: DbExecutor,
  values: TemplateContent & {
    readonly name: string;
    readonly actorId: string;
    readonly now: Date;
  },
) {
  const { actorId, now, ...content } = values;
  const [inserted] = await db
    .insert(offerTemplate)
    .values({
      ...content,
      createdBy: actorId,
      updatedBy: actorId,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing()
    .returning(templateColumns);
  return inserted ?? null;
}

export async function updateOfferTemplate(
  db: DbExecutor,
  id: string,
  expectedVersion: number,
  values: TemplateContent & { readonly actorId: string; readonly now: Date },
) {
  const { actorId, now, ...content } = values;
  const [updated] = await db
    .update(offerTemplate)
    .set({
      ...content,
      version: expectedVersion + 1,
      updatedBy: actorId,
      updatedAt: now,
    })
    .where(
      and(
        eq(offerTemplate.id, id),
        eq(offerTemplate.version, expectedVersion),
        sql`${offerTemplate.isActive}`,
      ),
    )
    .returning(templateColumns);
  return updated ?? null;
}
