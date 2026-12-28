const view = pm.response.json();
pm.test('no draft terms reach this role', () => {
  pm.expect(view.state).to.equal('PREPARING');
  pm.expect(view.versions).to.deep.equal([]);
  pm.expect(view.actions).to.deep.equal([]);
  pm.expect(view.warnings).to.deep.equal([]);
  pm.expect(pm.response.text()).to.not.include('350000');
});
