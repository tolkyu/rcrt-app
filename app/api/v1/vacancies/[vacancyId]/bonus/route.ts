import { vacancyBonusSchema } from '@/lib/schemas/bonus';
import { vacancyIdParamsSchema } from '@/lib/schemas/vacancy';
import { defineRoute } from '@/server/http/route';
import { getVacancyBonus } from '@/server/services/vacancy-bonus';

export const dynamic = 'force-dynamic';

export const GET = defineRoute(
  {
    method: 'GET',
    path: '/vacancies/{vacancyId}/bonus',
    operationId: 'getVacancyBonus',
    permission: 'bonus.amount.read',
    summary:
      'Bonus of one vacancy (BONUS-16, D302): Admin, the Head Recruiter of the vertical and the assigned Recruiter. 404 for every other role and for a vacancy outside the scope; `nextChangeFrom` and `editing` only for holders of a bonus decide or request right',
    tags: ['Bonuses'],
    params: vacancyIdParamsSchema,
    response: vacancyBonusSchema,
    errors: [404],
  },
  (ctx, { params }) => getVacancyBonus(ctx, params.vacancyId),
);
