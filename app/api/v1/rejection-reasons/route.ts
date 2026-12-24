import {
  rejectionReasonOptionsSchema,
  rejectionReasonQuerySchema,
} from '@/lib/schemas/application';
import { defineRoute } from '@/server/http/route';
import { listRejectionReasons } from '@/server/services/rejection-reasons';

export const dynamic = 'force-dynamic';
export const GET = defineRoute(
  {
    method: 'GET',
    path: '/rejection-reasons',
    operationId: 'listRejectionReasons',
    permission: 'application.read',
    summary:
      'Active rejection reasons the form offers, in list order (Q-69, Q-118). `audience=RECRUITER` (default) lists the reasons of the reject form and needs the right to reject; `audience=TEAM_LEAD` lists `TL_DECLINED_PROFILE`, `SALARY_MISMATCH` and `OTHER` and needs the Team Lead decision right (also on behalf, D194); `audience=HR` lists the reasons of the reject form and needs `application.reject.hr`; `audience=TL_INTERVIEW` lists `TL_INTERVIEW_FAILED`, `SALARY_MISMATCH` and `OTHER` for «Not pass» and needs `application.interview.reject`. System reasons are never listed. 400 for an unknown audience; 403 without the right of the audience; 404 without any application access',
    tags: ['Applications'],
    query: rejectionReasonQuerySchema,
    response: rejectionReasonOptionsSchema,
    errors: [403, 404],
  },
  (ctx, { query }) => listRejectionReasons(ctx, query),
);
