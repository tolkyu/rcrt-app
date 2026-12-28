const card = pm.response.json();
pm.test('every application of the throwaway candidate is closed', () => {
  pm.expect(card.canDelete).to.equal(true);
});
pm.collectionVariables.set('flow_cand_a_ver', card.version);
