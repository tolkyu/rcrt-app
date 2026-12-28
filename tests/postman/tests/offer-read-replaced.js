const view = pm.response.json();
pm.test('version 1 is replaced by a draft version 2', () => {
  pm.expect(view.versions.map((v) => [v.versionNo, v.state])).to.deep.equal([
    [2, 'DRAFT'],
    [1, 'SUPERSEDED'],
  ]);
  pm.expect(view.versions[1].supersededCause).to.equal('NEW_VERSION');
});
pm.collectionVariables.set('offer_id', view.versions[0].id);
