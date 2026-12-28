const app = pm.response.json();
pm.test('the stage stays and the version grows', () => {
  pm.expect(app.stage).to.equal('OFFER');
  pm.expect(app.version).to.be.above(
    Number(pm.collectionVariables.get('flow_ver')),
  );
});
pm.collectionVariables.set('flow_prev', pm.collectionVariables.get('flow_ver'));
pm.collectionVariables.set('flow_ver', app.version);
