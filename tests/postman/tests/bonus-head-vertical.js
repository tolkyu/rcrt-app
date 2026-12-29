const { items } = pm.response.json();
pm.test('only the own vertical is listed', () => {
  pm.expect([...new Set(items.map((p) => p.verticalId))]).to.deep.equal([
    pm.collectionVariables.get('bonus_vertical_id'),
  ]);
});
