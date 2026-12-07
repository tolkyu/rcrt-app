import { isSourcerAssignment } from '../authz/types';

/** D140, D148: the one rule for who may hold a candidate as sourcer or owner: an active, activated Recruiter or Head Recruiter of the candidate's vertical. */
export const isEligibleSourcerRow = (
  user: { readonly isActive: boolean; readonly activatedAt: Date | null },
  role: { readonly role: string },
) => isSourcerAssignment(role) && user.isActive && user.activatedAt !== null;
