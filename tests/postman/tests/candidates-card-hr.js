const card = pm.response.json();
pm.test('contacts are shown to HR, status is not', () => {
  pm.expect(card.contacts).to.have.all.keys('email', 'phone', 'telegram');
  pm.expect(card.contacts.email).to.match(/@example\.com$/);
  pm.expect(card).to.not.have.any.keys('status', 'formerEmployee');
});
pm.test('the application that reached Polygraph is visible', () => {
  pm.expect(card.applications).to.have.length(1);
  pm.expect(card.applications[0].stage).to.equal('PROBATION');
});
pm.test('HR may not edit (D159)', () => {
  pm.expect(card.canEdit).to.equal(false);
});
