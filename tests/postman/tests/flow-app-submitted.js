const app = pm.response.json();
pm.test('the Team Lead has the candidate', () => {
  pm.expect(app.stage).to.equal('SUBMITTED_TO_TL');
});
pm.collectionVariables.set('flow_app', app.id);
pm.collectionVariables.set('flow_ver', app.version);
pm.collectionVariables.set(
  'flow_soon',
  new Date(Date.now() + 6000).toISOString(),
);
