pm.test('a reader has no action', () => {
  pm.expect(pm.response.json().actions).to.deep.equal([]);
});
