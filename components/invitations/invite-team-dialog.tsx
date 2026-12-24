'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRoleLabel } from '@/components/auth/use-role-label';
import { Checkbox } from '@/components/ui/checkbox';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { ApiError } from '@/lib/api-client';
import type { InvitedRole } from '@/lib/invite-rules';
import { FULL_NAME_MAX } from '@/lib/profile-name';
import { createInviteRequest } from '@/lib/queries/invitations';
import { queryKeys } from '@/lib/query-keys';
import { createInviteSchema } from '@/lib/schemas/auth';
import { toast } from '@/lib/toast';
import {
  InviteDialogFooter,
  InviteDialogHeader,
  InvitePersonFields,
} from '../settings/invite-person-fields';

export interface TeamPair {
  readonly role: InvitedRole;
  readonly verticalId: string;
  readonly verticalName: string;
}

type NameError = 'nameRequired' | 'nameTooLong';
type EmailError = 'emailRequired' | 'emailInvalid' | 'duplicate' | 'own';

const pairKey = (pair: TeamPair) => `${pair.role}|${pair.verticalId}`;

export function InviteTeamDialog({
  pairs,
  onClose,
  onShowUser,
}: {
  pairs: readonly TeamPair[];
  onClose: () => void;
  onShowUser: (userId: string) => void;
}) {
  const t = useTranslations('invitations');
  const tDialog = useTranslations('settings.users.inviteDialog');
  const tCommon = useTranslations('settings.common');
  const tClose = useTranslations('common');
  const roleLabel = useRoleLabel();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [selected, setSelected] = useState<ReadonlySet<string>>(
    new Set(pairs.length === 1 && pairs[0] ? [pairKey(pairs[0])] : []),
  );
  const [nameError, setNameError] = useState<NameError | null>(null);
  const [emailError, setEmailError] = useState<EmailError | null>(null);
  const [rolesError, setRolesError] = useState(false);
  const [limited, setLimited] = useState(false);
  const [ownUserId, setOwnUserId] = useState<string | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const rolesRef = useRef<HTMLFieldSetElement>(null);
  const refocus = useRef<HTMLElement | null>(null);
  const lock = useRef(false);

  const invite = useMutation({
    mutationFn: createInviteRequest,
    onSuccess: (created, payload) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.ownInvites() });
      if (created.delivered)
        toast.success(
          tDialog('toastSent', {
            email: payload.email.trim().toLowerCase(),
            at: new Date(created.expiresAt),
          }),
        );
      else toast.error(t('notDelivered'));
      onClose();
    },
    onError: (failure) => {
      lock.current = false;
      if (failure instanceof ApiError) {
        if (failure.code === 'RATE_LIMITED') return setLimited(true);
        if (
          failure.code === 'INVITE_EMAIL_UNAVAILABLE' ||
          failure.code === 'INVITE_OWN' ||
          failure.code === 'INVITE_PENDING'
        ) {
          setOwnUserId(failure.details.userId ?? null);
          setEmailError(failure.code === 'INVITE_OWN' ? 'own' : 'duplicate');
          refocus.current = emailRef.current;
          return;
        }
        if (failure.status === 404 || failure.status === 403) {
          toast.error(t('gone'));
          onClose();
          return router.refresh();
        }
        if (failure.status === 400) {
          const paths = failure.fieldErrors.map((field) => field.path);
          if (paths.some((path) => path.startsWith('body.fullName')))
            return setNameError('nameRequired');
          if (paths.some((path) => path.startsWith('body.email')))
            return setEmailError('emailInvalid');
        }
      }
      toast.error(tCommon('saveFailed'));
    },
  });

  useEffect(() => {
    if (invite.isPending || !refocus.current) return;
    refocus.current.focus();
    refocus.current = null;
  }, [invite.isPending]);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (lock.current) return;
    const roles = pairs
      .filter((pair) => selected.has(pairKey(pair)))
      .map(({ role, verticalId }) => ({ role, verticalId }));
    const parsed = createInviteSchema.safeParse({ fullName, email, roles });
    const issues = parsed.success ? [] : parsed.error.issues;
    const nameIssue = issues.find((issue) => issue.path[0] === 'fullName');
    const badName: NameError | null = nameIssue
      ? nameIssue.code === 'too_big'
        ? 'nameTooLong'
        : 'nameRequired'
      : null;
    const badEmail: EmailError | null = issues.some(
      (issue) => issue.path[0] === 'email',
    )
      ? email.trim()
        ? 'emailInvalid'
        : 'emailRequired'
      : null;
    setNameError(badName);
    setEmailError(badEmail);
    setRolesError(roles.length === 0);
    setLimited(false);
    if (badName) return nameRef.current?.focus();
    if (badEmail) return emailRef.current?.focus();
    if (roles.length === 0)
      return rolesRef.current?.querySelector('button')?.focus();
    lock.current = true;
    invite.mutate({ fullName, email, roles });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => !open && !invite.isPending && onClose()}
    >
      <DialogContent closeLabel={tClose('close')}>
        <InviteDialogHeader
          title={t('dialogTitle')}
          description={tDialog('description')}
        />
        <form onSubmit={submit} noValidate className="flex flex-col gap-6">
          <fieldset disabled={invite.isPending} className="contents">
            <InvitePersonFields
              nameRef={nameRef}
              emailRef={emailRef}
              fullName={fullName}
              email={email}
              nameError={
                nameError
                  ? tDialog(
                      `errors.${nameError}`,
                      nameError === 'nameTooLong' ? { max: FULL_NAME_MAX } : {},
                    )
                  : null
              }
              emailError={
                emailError === 'duplicate' || emailError === 'own'
                  ? t(`errors.${emailError}`)
                  : emailError
                    ? tDialog(`errors.${emailError}`)
                    : null
              }
              emailAction={
                emailError === 'own' &&
                ownUserId && (
                  <button
                    type="button"
                    className="text-link min-h-11 self-start text-sm font-medium hover:underline md:min-h-0"
                    onClick={() => onShowUser(ownUserId)}
                  >
                    {tDialog('errors.showInList')}
                  </button>
                )
              }
              onName={(value) => {
                setFullName(value);
                setNameError(null);
              }}
              onEmail={(value) => {
                setEmail(value);
                setEmailError(null);
              }}
            />
            <fieldset
              ref={rolesRef}
              className="flex flex-col gap-2"
              aria-describedby={rolesError ? 'invite-roles-error' : undefined}
            >
              <legend className="text-foreground mb-1 text-base font-semibold">
                {t('rolesTitle')}{' '}
                <span aria-hidden="true">{tDialog('requiredIndicator')}</span>
              </legend>
              {pairs.map((pair) => {
                const key = pairKey(pair);
                return (
                  <label
                    key={key}
                    className="text-foreground flex min-h-11 items-center gap-3 text-sm"
                  >
                    <Checkbox
                      checked={selected.has(key)}
                      onCheckedChange={(on) => {
                        setSelected((current) => {
                          const next = new Set(current);
                          if (on === true) next.add(key);
                          else next.delete(key);
                          return next;
                        });
                        setRolesError(false);
                      }}
                    />
                    <span className="[overflow-wrap:anywhere]">
                      {roleLabel(pair.role, pair.verticalName)}
                    </span>
                  </label>
                );
              })}
              {rolesError && (
                <p id="invite-roles-error" className="text-error-text text-sm">
                  {tDialog('errors.rolesRequired')}
                </p>
              )}
            </fieldset>
          </fieldset>
          {limited && (
            <p role="alert" className="text-error-text text-sm">
              {t('errors.limit')}
            </p>
          )}
          <InviteDialogFooter pending={invite.isPending} onCancel={onClose} />
        </form>
      </DialogContent>
    </Dialog>
  );
}
