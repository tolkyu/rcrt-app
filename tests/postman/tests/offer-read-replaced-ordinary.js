const view = pm.response.json();
pm.test('only the sent version 1 is visible', () => {
  pm.expect(view.state).to.equal('PREPARING');
  pm.expect(view.versions.map((v) => [v.versionNo, v.state])).to.deep.equal([
    [1, 'SUPERSEDED'],
  ]);
});
