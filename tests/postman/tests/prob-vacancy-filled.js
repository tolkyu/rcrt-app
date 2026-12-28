const vacancy = pm.response.json();
pm.test('the vacancy is filled', () => {
  pm.expect(vacancy.status).to.equal('FILLED');
});
pm.collectionVariables.set('prob_vac_2_ver', vacancy.version);
