import {
  APPLICATION_LIST_CLASS,
  APPLICATION_SKELETON_ROWS,
} from './vacancy-candidates-geometry';
import { VacancyApplicationRowSkeleton } from './vacancy-application-row';

export function VacancyCandidatesSkeleton() {
  return (
    <ul className={`${APPLICATION_LIST_CLASS} list-none`} aria-hidden="true">
      {Array.from({ length: APPLICATION_SKELETON_ROWS }, (_, index) => (
        <VacancyApplicationRowSkeleton key={index} />
      ))}
    </ul>
  );
}
