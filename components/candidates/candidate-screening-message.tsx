'use client';

import { useId } from 'react';
import { Button } from '@/components/ui/button';
import {
  useInterviewMessage,
  type InterviewMessageProps,
} from './candidate-interview-message';
import CandidateReadyMessage from './candidate-ready-message';

export default function CandidateScreeningMessage({
  open,
  onToggle,
  ...props
}: InterviewMessageProps & { open: boolean; onToggle: () => void }) {
  const id = useId();
  const message = useInterviewMessage(props);
  if (!message) return null;
  return (
    <>
      <Button
        type="button"
        variant="outline"
        className="h-11"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={onToggle}
      >
        {message.title}
      </Button>
      {open && (
        <div id={id} className="basis-full">
          <CandidateReadyMessage {...message} hideTitle />
        </div>
      )}
    </>
  );
}
