import { CandidateCardSkeleton } from '@/components/candidates/candidate-card-skeleton';

export default function CandidateCardLoading() {
  return (
    <div className="skeleton-delayed">
      <CandidateCardSkeleton />
    </div>
  );
}
