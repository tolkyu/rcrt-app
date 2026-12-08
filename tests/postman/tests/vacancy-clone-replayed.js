pm.test('the replay is the same clone, not a second draft', () => {
  pm.expect(pm.response.json().id).to.equal(
    pm.collectionVariables.get('vacancy_clone_id'),
  );
});
