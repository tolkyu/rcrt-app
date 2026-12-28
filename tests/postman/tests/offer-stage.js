const app = pm.response.json();
pm.test('the application is at the offer stage', () => {
  pm.expect(app.stage).to.equal('OFFER');
});
pm.collectionVariables.set('flow_app', app.id);
pm.collectionVariables.set('flow_ver', app.version);
