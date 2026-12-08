const card = pm.response.json();
pm.test('the card no longer carries the former-employee flag', () => {
  pm.expect(card.formerEmployee).to.equal(false);
});
pm.test('the clear is the second version bump', () => {
  pm.expect(card.version).to.equal(3);
});
