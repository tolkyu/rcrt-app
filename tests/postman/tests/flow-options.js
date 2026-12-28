const options = pm.response.json();
const next = options.items.find(
  (item) => item.vacancyId === pm.collectionVariables.get('flow_vac_b'),
);
pm.test('the direct submission offers the next Team Lead', () => {
  pm.expect(options.offer).to.equal('SUGGEST');
  pm.expect(next.skip).to.equal(null);
});
pm.collectionVariables.set('flow_ver', options.version);
