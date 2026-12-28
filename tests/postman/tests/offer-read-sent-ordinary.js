const view = pm.response.json();
pm.test('the sent terms are shown without letter actions', () => {
  pm.expect(view.state).to.equal('SENT');
  pm.expect(view.versions[0].terms.amountMinor).to.equal('360000');
  pm.expect(view.versions[0]).to.not.have.property('decline');
  pm.expect(view.actions).to.deep.equal([]);
  pm.expect(view.warnings).to.deep.equal([]);
  pm.expect(view).to.not.have.property('message');
  pm.expect(pm.response.text()).to.not.include('url');
});
