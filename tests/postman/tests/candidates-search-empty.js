pm.test('no match and no further page', () => {
  pm.expect(pm.response.json()).to.deep.equal({ items: [], nextCursor: null });
});
