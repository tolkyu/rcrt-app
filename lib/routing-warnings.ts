export const ROUTING_WARNINGS = [
  'TL_REJECTED_RECENTLY',
  'ACTIVE_IN_OTHER_GROUP',
] as const;
export type RoutingWarning = (typeof ROUTING_WARNINGS)[number];
