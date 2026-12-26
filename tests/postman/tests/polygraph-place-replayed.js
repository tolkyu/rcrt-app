pm.test('the replay is the stored place', () =>
  pm
    .expect(pm.response.json().id)
    .to.equal(pm.collectionVariables.get('place_id')),
);
