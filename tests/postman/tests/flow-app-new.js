const app = pm.response.json();
pm.test('the application starts at NEW', () => {
  pm.expect(app.stage).to.equal('NEW');
});
pm.collectionVariables.set('flow_app', app.id);
pm.collectionVariables.set('flow_ver', app.version);
pm.collectionVariables.set(
  'flow_soon',
  new Date(Date.now() + 6000).toISOString(),
);
