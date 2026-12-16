import { z } from 'zod';

const count = z.number().int().min(0).nullable();

export const dashboardKpiSchema = z
  .strictObject({
    candidates: count.meta({
      description:
        'Distinct people the caller may open who have a visible application in an active stage. Null when the caller has no candidate.read grant.',
    }),
    openVacancies: count.meta({
      description:
        'Visible vacancies in status OPEN. Null when the caller has no vacancy.read grant.',
    }),
    interviews: count.meta({
      description:
        'Unique candidates with a visible application at TL_INTERVIEW. Null when the caller has no candidate.read grant.',
    }),
    startedThisMonth: count.meta({
      description:
        'Visible applications that entered PROBATION in the current Europe/Kyiv calendar month. Null when the caller has no candidate.read grant.',
    }),
  })
  .meta({ id: 'DashboardKpi' });
export type DashboardKpi = z.output<typeof dashboardKpiSchema>;
