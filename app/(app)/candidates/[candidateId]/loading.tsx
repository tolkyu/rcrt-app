import { CandidateCardFrame } from '@/components/candidates/candidate-card-frame';
import { CandidateCardSkeleton } from '@/components/candidates/candidate-card-skeleton';

export default function CandidateCardLoading() {
  return (
    <div className="skeleton-delayed">
      <CandidateCardFrame href="/candidates">
        <CandidateCardSkeleton />
      </CandidateCardFrame>
    </div>
  );
}
