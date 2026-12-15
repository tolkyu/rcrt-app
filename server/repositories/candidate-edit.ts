import { and, eq, sql, type SQL } from 'drizzle-orm';
import type { DbExecutor } from '../db';
import { candidate } from '../db/schema';
import { mapCandidateKeyViolation, type NewCandidate } from './candidate';

export type CandidateEditChanges = Partial<
  Pick<
    NewCandidate,
    | 'fullName'
    | 'email'
    | 'emailNormalized'
    | 'phone'
    | 'phoneE164'
    | 'telegram'
    | 'telegramNormalized'
    | 'linkedinUrl'
    | 'linkedinNormalized'
    | 'portfolioUrls'
    | 'location'
    | 'currentCompany'
    | 'currentTitle'
    | 'expectedSalaryMinor'
    | 'expectedSalaryCurrency'
    | 'summaryDoc'
    | 'tags'
    | 'sourceChannel'
    | 'consentGivenOn'
    | 'searchName'
    | 'searchContacts'
    | 'formerEmployee'
    | 'formerEmployeeLeftOn'
  >
>;

function selectCandidateForEdit(
  db: DbExecutor,
  candidateId: string,
  scopes: { readonly read: SQL; readonly edit: SQL },
) {
  return db
    .select({
      id: candidate.id,
      verticalId: candidate.verticalId,
      sourcerId: candidate.sourcerId,
      ownerId: candidate.ownerId,
      formerEmployee: candidate.formerEmployee,
      formerEmployeeLeftOn: candidate.formerEmployeeLeftOn,
      version: candidate.version,
      fullName: candidate.fullName,
      email: candidate.email,
      emailNormalized: candidate.emailNormalized,
      phone: candidate.phone,
      phoneE164: candidate.phoneE164,
      telegram: candidate.telegram,
      telegramNormalized: candidate.telegramNormalized,
      linkedinUrl: candidate.linkedinUrl,
      linkedinNormalized: candidate.linkedinNormalized,
      portfolioUrls: candidate.portfolioUrls,
      location: candidate.location,
      currentCompany: candidate.currentCompany,
      currentTitle: candidate.currentTitle,
      expectedSalaryMinor: candidate.expectedSalaryMinor,
      expectedSalaryCurrency: candidate.expectedSalaryCurrency,
      summaryDoc: candidate.summaryDoc,
      tags: candidate.tags,
      sourceChannel: candidate.sourceChannel,
      consentGivenOn: candidate.consentGivenOn,
      canEdit: sql<boolean>`coalesce(${scopes.edit}, false)`,
    })
    .from(candidate)
    .where(and(eq(candidate.id, candidateId), scopes.read));
}

export async function lockCandidateForEdit(
  ...args: Parameters<typeof selectCandidateForEdit>
) {
  const [row] = await selectCandidateForEdit(...args).for('update');
  return row ?? null;
}

export async function readCandidateForEdit(
  ...args: Parameters<typeof selectCandidateForEdit>
) {
  const [row] = await selectCandidateForEdit(...args);
  return row ?? null;
}

export type CandidateEditRow = NonNullable<
  Awaited<ReturnType<typeof lockCandidateForEdit>>
>;

export async function updateCandidateRow(
  db: DbExecutor,
  candidateId: string,
  expectedVersion: number,
  changes: CandidateEditChanges,
  now: Date,
): Promise<boolean> {
  try {
    const rows = await db
      .update(candidate)
      .set({
        ...changes,
        version: sql`${candidate.version} + 1`,
        updatedAt: now,
      })
      .where(
        and(
          eq(candidate.id, candidateId),
          eq(candidate.version, expectedVersion),
        ),
      )
      .returning({ id: candidate.id });
    return rows.length === 1;
  } catch (error) {
    throw mapCandidateKeyViolation(error);
  }
}
