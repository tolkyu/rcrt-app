'use client';

import { ExternalLink, MapPin, X } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, type ReactNode } from 'react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import type { CalendarEventItem } from '@/lib/schemas/calendar';
import { useMobile } from '@/lib/use-mobile';
import { cn } from '@/lib/utils';
import { dayTitle, timeRange } from './calendar-format';
import {
  candidateHref,
  canJoin,
  endsAt,
  eventIdOf,
  eventState,
} from './calendar-model';
import { CalendarStateBadge } from './calendar-state-badge';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-muted-foreground text-xs font-medium">{title}</h3>
      {children}
    </div>
  );
}

interface DetailsProps {
  event: CalendarEventItem;
  day: string;
  now: number;
  busy: boolean;
  failed: boolean;
  onDownload: () => void;
}

function CalendarEventDetails({
  event,
  day,
  now,
  busy,
  failed,
  onDownload,
  docked,
}: DetailsProps & { docked?: boolean }) {
  const t = useTranslations('calendar');
  const tCommon = useTranslations('common');
  const tFormat = useTranslations('vacancies.workFormat');
  const { meetUrl, vacancy } = event;
  const actionClass = 'h-12 w-full md:h-11';
  const paired = cn(actionClass, docked && 'px-2');
  return (
    <>
      <div>
        <CalendarStateBadge state={eventState(event)} />
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-foreground text-heading-lg">
          {t(`kindFull.${event.kind}`)}
        </p>
        <p className="text-foreground text-sm tabular-nums">
          {timeRange(event.startsAt, endsAt(event), ' ')}
        </p>
        <p className="text-muted-foreground text-sm">{dayTitle(day)}</p>
      </div>
      {meetUrl && (
        <div className="flex gap-2 text-sm">
          <MapPin
            aria-hidden="true"
            className="text-muted-foreground mt-0.5 size-4 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-foreground">{t('panel.place')}</p>
            <p className="text-muted-foreground break-all">
              {meetUrl.replace(/^https:\/\//, '')}
            </p>
          </div>
        </div>
      )}
      {event.kind === 'POLYGRAPH' && event.place && (
        <div className="flex gap-2 text-sm">
          <MapPin
            aria-hidden="true"
            className="text-muted-foreground mt-0.5 size-4 shrink-0"
          />
          <div className="min-w-0">
            <p className="text-foreground">{t('panel.venue')}</p>
            <p className="text-muted-foreground [overflow-wrap:anywhere]">
              {event.place}
            </p>
          </div>
        </div>
      )}
      <Section title={t('panel.candidate')}>
        <div className="flex items-center gap-2 text-sm">
          <Avatar name={event.candidateName} />
          <span className="text-foreground min-w-0 [overflow-wrap:anywhere]">
            {event.candidateName}
          </span>
        </div>
      </Section>
      <Section title={t('panel.vacancy')}>
        <div className="text-sm [overflow-wrap:anywhere]">
          <p className="text-foreground">{vacancy.title}</p>
          <p className="text-muted-foreground">
            {[
              event.vertical.name,
              vacancy.workFormat && tFormat(vacancy.workFormat),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
      </Section>
      <Section
        title={t(
          event.kind === 'POLYGRAPH' ? 'panel.hr' : 'panel.participants',
        )}
      >
        <ul className="flex flex-col gap-2 text-sm">
          {event.participants.map((person) => (
            <li key={person.userId} className="flex items-center gap-2">
              <Avatar name={person.name} />
              <span className="text-foreground min-w-0 [overflow-wrap:anywhere]">
                {person.name}
                {event.kind !== 'POLYGRAPH' &&
                  person.role &&
                  ` · ${tCommon(`roles.${person.role}`)}`}
                {person.organiser && ` (${t('panel.organiser')})`}
              </span>
            </li>
          ))}
        </ul>
      </Section>
      {event.recruiterSummary && (
        <Section title={t('panel.summary')}>
          <p className="text-foreground text-sm [overflow-wrap:anywhere] whitespace-pre-line">
            {event.recruiterSummary}
          </p>
        </Section>
      )}
      <div
        className={cn(
          'bg-surface sticky bottom-0 mt-auto shrink-0 gap-2 pt-2 pb-[max(1.25rem,env(safe-area-inset-bottom))]',
          docked
            ? 'grid grid-cols-2 before:pointer-events-none before:absolute before:inset-x-0 before:-top-4 before:h-4 before:[background:linear-gradient(to_top,var(--color-surface),transparent)]'
            : 'flex flex-col',
        )}
      >
        {meetUrl && canJoin(event, now) && (
          <Button asChild className={cn(actionClass, docked && 'col-span-2')}>
            <a href={meetUrl} target="_blank" rel="noopener noreferrer">
              {t('panel.join')}
              <ExternalLink aria-hidden="true" />
            </a>
          </Button>
        )}
        <Button
          variant="outline"
          className={paired}
          aria-busy={busy || undefined}
          onClick={onDownload}
        >
          {t('panel.addToCalendar')}
        </Button>
        {failed && (
          <p role="alert" className="text-error-text col-span-full text-sm">
            {t('downloadFailed')}
          </p>
        )}
        <Button asChild variant="outline" className={paired}>
          <Link href={candidateHref(event)} prefetch={false}>
            {t('panel.openCard')}
          </Link>
        </Button>
      </div>
    </>
  );
}

export function CalendarEventPanel({
  onClose,
  ...details
}: DetailsProps & { onClose: () => void }) {
  const t = useTranslations('calendar');
  const tCommon = useTranslations('common');
  const mobile = useMobile();
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side={mobile ? 'bottom' : 'right'}
        size="sm"
        closeLabel={tCommon('close')}
        aria-describedby={undefined}
        className="gap-3 pt-5 pr-[max(1.25rem,env(safe-area-inset-right))] pb-0 pl-5 max-md:max-h-[92dvh]"
        onOpenAutoFocus={(focus) => {
          focus.preventDefault();
          heading.current?.focus();
        }}
      >
        <SheetTitle
          ref={heading}
          tabIndex={-1}
          className="mr-10 text-base font-semibold"
        >
          {t('panel.title')}
        </SheetTitle>
        <CalendarEventDetails {...details} />
      </SheetContent>
    </Sheet>
  );
}

export function CalendarDockedPanel({
  onClose,
  ...details
}: DetailsProps & { onClose: () => void }) {
  const t = useTranslations('calendar');
  const tCommon = useTranslations('common');
  const heading = useRef<HTMLHeadingElement>(null);
  const shown = eventIdOf(details.event);
  const region = useRef<HTMLElement>(null);
  useEffect(() => heading.current?.focus(), [shown]);
  useEffect(() => {
    const node = region.current;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    node?.addEventListener('keydown', onKeyDown);
    return () => node?.removeEventListener('keydown', onKeyDown);
  }, [onClose]);
  return (
    <section
      ref={region}
      aria-labelledby="calendar-panel-title"
      className="flex min-h-full flex-col gap-3 px-5 pt-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2
          id="calendar-panel-title"
          ref={heading}
          tabIndex={-1}
          className="text-foreground text-base font-semibold"
        >
          {t('panel.title')}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          className="-mr-2 size-11"
          aria-label={tCommon('close')}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </Button>
      </div>
      <CalendarEventDetails {...details} docked />
    </section>
  );
}
