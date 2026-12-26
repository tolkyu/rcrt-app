const place = pm.response.json();
pm.test('switched off with a new version', () => {
  pm.expect(place.isActive).to.equal(false);
  pm.expect(place.version).to.equal(2);
});
