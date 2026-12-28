const view = pm.response.json();
pm.test('no draft and no replacement reason', () => {
  pm.expect(view.state).to.equal('PREPARING');
  pm.expect(view.versions.map((v) => v.versionNo)).to.deep.equal([2, 1]);
  pm.expect(pm.response.text()).to.not.include('Приватна причина');
});
