const { items } = pm.response.json();
pm.test('the candidate is found', () => {
  pm.expect(items.map((c) => c.fullName)).to.deep.equal(['Ігор Бондаренко']);
});
