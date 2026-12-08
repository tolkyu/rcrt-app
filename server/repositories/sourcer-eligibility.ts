import { isSourcerAssignment } from '../authz/types';

export const isEligibleSourcerRow = (
  user: { readonly isActive: boolean; readonly activatedAt: Date | null },
  role: { readonly role: string },
) => isSourcerAssignment(role) && user.isActive && user.activatedAt !== null;
