const view = pm.response.json();
pm.test('version 3 is a draft over the replaced acceptance', () => {
  pm.expect(view.versions.map((v) => [v.versionNo, v.state])).to.deep.equal([
    [3, 'DRAFT'],
    [2, 'SUPERSEDED'],
    [1, 'SUPERSEDED'],
  ]);
});
pm.collectionVariables.set('offer_id', view.versions[0].id);
