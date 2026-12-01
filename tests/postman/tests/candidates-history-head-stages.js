const { items } = pm.response.json();
pm.test('only stage events, each with its transition', () => {
  pm.expect(items.length).to.be.greaterThan(0);
  items.forEach((e) => {
    pm.expect(e.type).to.be.oneOf([
      'application.created',
      'application.stage_changed',
    ]);
    if (e.type === 'application.stage_changed')
      pm.expect(e.data).to.include.all.keys('from', 'to');
  });
});
