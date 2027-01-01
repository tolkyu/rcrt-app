const { items, totals } = pm.response.json();
pm.test('totals name every state', () => {
  pm.expect(Object.keys(totals).sort()).to.deep.equal([
    'CANCELLED',
    'EARNED',
    'PAID',
    'PLANNED',
  ]);
});
pm.collectionVariables.set(
  'bonus_application_id',
  items.find((item) => item.link).link.applicationId,
);
