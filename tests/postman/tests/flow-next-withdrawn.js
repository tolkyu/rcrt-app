const app = pm.response.json();
pm.test('the routed application is withdrawn', () => {
  pm.expect(app.stage).to.equal('WITHDRAWN');
});
pm.collectionVariables.set('flow_next_ver', app.version);
