import type { ApplicationDto } from '../../lib/schemas/application';
import type { SchedulePolygraphInput } from '../../lib/schemas/polygraph';
import type { RequestContext } from '../context/request-context';
import { ValidationError } from '../http/errors';
import { findLocation, updateAttempt } from '../repositories/polygraph';
import { addressees } from './shared/addressees';
import { writePolygraph } from './shared/polygraph-write';

export const schedulePolygraph = (
  ctx: RequestContext,
  applicationId: string,
  body: SchedulePolygraphInput,
  rawKey: string,
): Promise<ApplicationDto> =>
  writePolygraph(ctx, applicationId, rawKey, {
    operation: 'polygraph.schedule',
    permissions: ['polygraph.schedule'],
    body,
    apply: async ({ tx, authors, locked, attempt, plan, now }) => {
      const { city, address, locationId = null } = body;
      const scheduledAt = new Date(body.scheduledAt);
      const { to } = plan({ type: 'schedule', scheduledAt, city, address });
      const location = locationId ? await findLocation(tx, locationId) : null;
      if (
        locationId &&
        !location?.isActive &&
        !(location && locationId === attempt.locationId)
      )
        throw new ValidationError([
          { path: 'body.locationId', code: 'not_eligible' },
        ]);
      const previousAt = attempt.scheduledAt;
      await updateAttempt(
        tx,
        attempt.id,
        {
          status: to,
          locationId,
          city,
          address,
          directions:
            location?.city === city && location.address === address
              ? location.directions
              : null,
          scheduledAt,
          ...(previousAt ? { rescheduledAt: now } : {}),
        },
        now,
      );
      const facts = {
        polygraphId: attempt.id,
        attemptNo: attempt.attemptNo,
        scheduledAt: scheduledAt.toISOString(),
        ...(await addressees(tx, {
          verticalId: locked.verticalId,
          actorId: authors.auth.userId,
          userIds: [locked.ownerId],
        })),
      };
      const fields = [
        ...(previousAt?.getTime() === scheduledAt.getTime()
          ? []
          : ['scheduled_at']),
        ...(attempt.city === city ? [] : ['city']),
        ...(attempt.address === address ? [] : ['address']),
      ];
      return previousAt
        ? {
            type: 'polygraph.rescheduled',
            payload: { ...facts, previousAt: previousAt.toISOString() },
            fields,
          }
        : { type: 'polygraph.scheduled', payload: facts, fields };
    },
  });
