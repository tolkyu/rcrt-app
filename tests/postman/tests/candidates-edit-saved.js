const card = pm.response.json();
pm.test('the edited card carries the new location', () => {
  pm.expect(card.location).to.equal('Львів');
});
pm.test('one version bump, then none for the same values', () => {
  pm.expect(card.version).to.equal(2);
});
pm.test('the caller still sees the contacts', () => {
  pm.expect(card.contacts).to.have.all.keys('email', 'phone', 'telegram');
});
