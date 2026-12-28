const card = pm.response.json();
pm.test('every application of the candidate is closed', () => {
  pm.expect(card.canDelete).to.equal(true);
});
pm.collectionVariables.set('prob_a_card', card.version);
