const card = pm.response.json();
pm.test('the card carries the former-employee flag', () => {
  pm.expect(card.formerEmployee).to.equal(true);
});
pm.test('one version bump, then none for the same date', () => {
  pm.expect(card.version).to.equal(2);
});
