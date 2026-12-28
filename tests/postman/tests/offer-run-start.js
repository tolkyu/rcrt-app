const lastSundayAt1 = (year, month) => {
  const end = new Date(Date.UTC(year, month + 1, 0, 1));
  return end.getTime() - end.getUTCDay() * 86400000;
};
const kyivDay = (days) => {
  const at = Date.now() + days * 86400000;
  const year = new Date(at).getUTCFullYear();
  const summer = at >= lastSundayAt1(year, 2) && at < lastSundayAt1(year, 9);
  return new Date(at + (summer ? 3 : 2) * 3600000).toISOString().slice(0, 10);
};
pm.collectionVariables.set('offer_run', Date.now().toString(36));
pm.collectionVariables.set('offer_today', kyivDay(0));
pm.collectionVariables.set('offer_past', kyivDay(-1));
pm.collectionVariables.set('offer_start', kyivDay(14));
pm.collectionVariables.set('offer_later', kyivDay(15));
