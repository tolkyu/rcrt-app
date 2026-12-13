export type CloneVerticals = 'ALL' | readonly string[];

export const coversCloneVertical = (
  verticals: CloneVerticals,
  verticalId: string,
): boolean => verticals === 'ALL' || verticals.includes(verticalId);
