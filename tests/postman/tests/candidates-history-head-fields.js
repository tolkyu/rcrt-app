const { items, nextCursor } = pm.response.json();
pm.test('a filter with no events gives an empty page and no cursor', () => {
  pm.expect(items).to.deep.equal([]);
  pm.expect(nextCursor).to.equal(null);
});
