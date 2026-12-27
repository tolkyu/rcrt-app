import { eq } from 'drizzle-orm';
import * as schema from '../../server/db/schema';
import { addVacancy, type Args } from './application-world';
import { tasksWorld } from './tasks-world';

type Attempt = Partial<typeof schema.polygraph.$inferInsert>;
type Placed = Parameters<Awaited<ReturnType<typeof tasksWorld>>['place']>[1];

export const PAST = new Date('2026-11-16T08:00:00Z');
export const FUTURE = new Date('2026-11-30T08:00:00Z');

export async function polygraphWorld(args: Args) {
  const w = await tasksWorld(args);
  const atStage = async (options: NonNullable<Placed> = {}) =>
    w.place('POLYGRAPH', {
      ...options,
      application: { maxStageReached: 5, ...options.application },
    });
  const attempt = async (applicationId: string, values: Attempt) => {
    const status = values.status ?? 'UNASSIGNED';
    const planned = !['UNASSIGNED', 'ASSIGNED', 'CANCELLED'].includes(status);
    await args.ctx.db.insert(schema.polygraph).values({
      applicationId,
      attemptNo: 1,
      status,
      ...(planned
        ? { scheduledAt: PAST, city: 'Київ', address: 'вул. Прихована, 1' }
        : {}),
      ...values,
    });
  };
  const placed = async (values: Attempt, options?: Placed) => {
    const application = await atStage(options);
    await attempt(application.id, values);
    return application;
  };
  const grant = (
    userId: string,
    role: 'HR' | 'HEAD_HR' | 'RECRUITER',
    verticalId: string,
  ) => args.ctx.db.insert(schema.userRole).values({ userId, role, verticalId });
  const vacancyWith = async (
    status: 'ON_HOLD' | 'CANCELLED' | 'FILLED',
    applicationId: string,
  ) => {
    const [row] = await args.ctx.db
      .select({ vacancyId: schema.application.vacancyId })
      .from(schema.application)
      .where(eq(schema.application.id, applicationId));
    await args.ctx.db
      .update(schema.vacancy)
      .set({
        status,
        ...(status === 'ON_HOLD' ? {} : { closedAt: PAST }),
        ...(status === 'CANCELLED' ? { cancelledAt: PAST } : {}),
      })
      .where(eq(schema.vacancy.id, row!.vacancyId));
  };
  const extraVacancy = async () => {
    const [own] = await args.ctx.db
      .select({ positionId: schema.vacancy.positionId })
      .from(schema.vacancy)
      .where(eq(schema.vacancy.id, w.ownVacancy));
    return addVacancy(args, {
      verticalId: w.verticalId,
      positionId: own!.positionId,
      createdBy: w.head.id,
      teamLeadId: w.teamLead.id,
    });
  };
  return { ...w, atStage, attempt, placed, grant, vacancyWith, extraVacancy };
}
