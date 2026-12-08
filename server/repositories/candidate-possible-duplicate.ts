import { and, desc, isNotNull, sql, type SQL } from 'drizzle-orm';
import { searchDigits } from '../../lib/candidate-search';
import {
  POSSIBLE_DUPLICATE_LIMIT,
  POSSIBLE_DUPLICATE_SIGNALS,
} from '../../lib/schemas/candidate-possible-duplicate';
import type { DbExecutor } from '../db';
import { candidate } from '../db/schema';

export const NAME_SIMILARITY_THRESHOLD = 0.6;
export const PHONE_SUFFIX_LENGTH = 7;
const DEFAULT_SIMILARITY_THRESHOLD = '0.3';

export interface PartialKeys {
  readonly phoneE164: string | null;
  readonly emailNormalized: string | null;
  readonly linkedinNormalized: string | null;
}

export interface PossibleDuplicateRow {
  readonly id: string;
  readonly fullName: string;
  readonly currentTitle: string | null;
  readonly currentCompany: string | null;
  readonly matchedOn: (typeof POSSIBLE_DUPLICATE_SIGNALS)[number][];
}

let trigramSchema: Promise<string> | null = null;

function trigramSchemaOf(db: DbExecutor): Promise<string> {
  trigramSchema ??= db
    .execute<{ name: string }>(
      sql`select n.nspname as name from pg_catalog.pg_extension e join pg_catalog.pg_namespace n on n.oid = e.extnamespace where e.extname = 'pg_trgm'`,
    )
    .then((rows) => {
      const name = rows[0]?.name;
      if (!name) throw new Error('pg_trgm is not installed');
      return name;
    })
    .catch((error: unknown) => {
      trigramSchema = null;
      throw error;
    });
  return trigramSchema;
}

const slugOf = (linkedinNormalized: string) =>
  linkedinNormalized.slice(linkedinNormalized.lastIndexOf('/') + 1);

export interface PossibleDuplicateInput {
  readonly foldedName: string;
  readonly keys: PartialKeys;
  readonly excludeId: string | null;
  readonly readable: SQL;
  readonly contacts: SQL;
}

export function possibleDuplicateQuery(
  db: DbExecutor,
  input: PossibleDuplicateInput,
  trigramSchemaName: string,
) {
  const ext = sql.identifier(trigramSchemaName);
  const similar = (left: SQL, right: string) =>
    sql`${left} OPERATOR(${ext}.%) ${right}::text`;
  const similarity = (left: SQL, right: string) =>
    sql`${ext}.similarity(${left}, ${right}::text)`;
  const { keys } = input;

  const phoneHit = keys.phoneE164
    ? sql`right(regexp_replace(${candidate.phoneE164}, '\\D', '', 'g'), ${PHONE_SUFFIX_LENGTH}) = ${searchDigits(keys.phoneE164).slice(-PHONE_SUFFIX_LENGTH)}`
    : sql`false`;
  const emailHit = keys.emailNormalized
    ? sql`split_part(${candidate.emailNormalized}, '@', 1) = ${keys.emailNormalized.split('@', 1)[0] ?? ''}`
    : sql`false`;
  const linkedinHit = keys.linkedinNormalized
    ? sql`${similarity(sql`regexp_replace(${candidate.linkedinNormalized}, '^.*/', '')`, slugOf(keys.linkedinNormalized))} >= ${NAME_SIMILARITY_THRESHOLD}`
    : sql`false`;
  const nameScore = similarity(sql`${candidate.searchName}`, input.foldedName);

  const notExact: SQL[] = [];
  if (keys.phoneE164)
    notExact.push(
      sql`${candidate.phoneE164} is distinct from ${keys.phoneE164}`,
    );
  if (keys.emailNormalized)
    notExact.push(
      sql`${candidate.emailNormalized} is distinct from ${keys.emailNormalized}`,
    );
  if (keys.linkedinNormalized)
    notExact.push(
      sql`${candidate.linkedinNormalized} is distinct from ${keys.linkedinNormalized}`,
    );
  if (input.excludeId)
    notExact.push(sql`${candidate.id} <> ${input.excludeId}::uuid`);

  const query = db
    .select({
      id: candidate.id,
      fullName: candidate.fullName,
      currentTitle: candidate.currentTitle,
      currentCompany: candidate.currentCompany,
      phone: sql<boolean>`${phoneHit}`,
      email: sql<boolean>`${emailHit}`,
      linkedin: sql<boolean>`${linkedinHit}`,
    })
    .from(candidate)
    .where(
      and(
        input.readable,
        input.contacts,
        isNotNull(candidate.fullName),
        similar(sql`${candidate.searchName}`, input.foldedName),
        sql`${nameScore} >= ${NAME_SIMILARITY_THRESHOLD}`,
        sql`(${phoneHit} or ${emailHit} or ${linkedinHit})`,
        ...notExact,
      ),
    )
    .orderBy(desc(nameScore), candidate.createdAt, candidate.id)
    .limit(POSSIBLE_DUPLICATE_LIMIT);
  return query;
}

export async function findPossibleDuplicates(
  db: DbExecutor,
  input: PossibleDuplicateInput,
): Promise<PossibleDuplicateRow[]> {
  const schemaName = await trigramSchemaOf(db);
  return db.transaction(async (tx) => {
    const [before] = await tx.execute<{ value: string | null }>(
      sql`select current_setting('pg_trgm.similarity_threshold', true) as value`,
    );
    await tx.execute(
      sql`select set_config('pg_trgm.similarity_threshold', ${String(NAME_SIMILARITY_THRESHOLD)}, true)`,
    );
    const rows = await possibleDuplicateQuery(tx, input, schemaName);
    await tx.execute(
      sql`select set_config('pg_trgm.similarity_threshold', ${before?.value || DEFAULT_SIMILARITY_THRESHOLD}, true)`,
    );
    return rows.flatMap((row) => {
      if (row.fullName === null) return [];
      const hits = {
        PHONE: row.phone,
        EMAIL: row.email,
        LINKEDIN: row.linkedin,
      };
      return [
        {
          id: row.id,
          fullName: row.fullName,
          currentTitle: row.currentTitle,
          currentCompany: row.currentCompany,
          matchedOn: POSSIBLE_DUPLICATE_SIGNALS.filter(
            (signal) => hits[signal],
          ),
        },
      ];
    });
  });
}
