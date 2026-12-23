pm.test('HR gets an empty list', () => {
  pm.expect(pm.response.json()).to.eql({ items: [], total: 0 });
});
