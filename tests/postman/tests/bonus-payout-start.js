const { items } = pm.response.json();
pm.test('an earned part is available for payment', () => {
  pm.expect(items.length).to.be.above(0);
});
pm.collectionVariables.set('bonus_payout_part_id', items[0].id);
