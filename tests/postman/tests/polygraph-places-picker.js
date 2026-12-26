pm.test('the switched off place is not offered', () =>
  pm
    .expect(pm.response.json().items.map((item) => item.id))
    .to.not.include(pm.collectionVariables.get('place_id')),
);
