const card = pm.response.json();
pm.test('every application of the throwaway candidate is closed', () => {
  pm.expect(card.canDelete).to.equal(true);
});
pm.collectionVariables.set('flow_cand_b_ver', card.version);
