const view = pm.response.json();
pm.test('there is no offer yet', () => {
  pm.expect(view.state).to.equal('NONE');
  pm.expect(view.versions).to.deep.equal([]);
});
