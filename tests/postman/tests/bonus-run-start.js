const { items } = pm.response.json();
const seeded = items.find((p) => p.name === 'Медіабаєр — Facebook');
pm.test('a seeded position shows its bonus', () => {
  pm.expect(seeded).to.include({
    amountMinor: '100000',
    scheme: 'SPLIT_30_70',
  });
});
pm.collectionVariables.set('bonus_run', Date.now().toString(36));
pm.collectionVariables.set('bonus_vertical_id', seeded.verticalId);
