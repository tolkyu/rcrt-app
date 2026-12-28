const app = pm.response.json();
pm.test('a routed application waits for the next Team Lead', () => {
  pm.expect(app.stage).to.equal('SUBMITTED_TO_TL');
  pm.expect(app.sourceType).to.equal('ROUTED');
  pm.expect(app.vacancyId).to.equal(pm.collectionVariables.get('flow_vac_b'));
});
pm.collectionVariables.set('flow_next', app.id);
pm.collectionVariables.set('flow_next_ver', app.version);
