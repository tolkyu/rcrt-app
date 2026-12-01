const card = pm.response.json();
pm.test(
  'the new vertical sees the candidate without the old vertical applications',
  () => {
    pm.expect(card.applications).to.deep.equal([]);
    pm.expect(card.status).to.equal('POOL');
    pm.expect(card.contacts).to.have.all.keys('email', 'phone', 'telegram');
  },
);
