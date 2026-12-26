const place = pm.response.json();
pm.test('the new place is active at version 1', () => {
  pm.expect(place.isActive).to.equal(true);
  pm.expect(place.version).to.equal(1);
  pm.expect(place.directions).to.equal(null);
});
pm.collectionVariables.set('place_id', place.id);
