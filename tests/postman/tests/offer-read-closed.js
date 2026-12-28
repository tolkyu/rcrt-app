const view = pm.response.json();
pm.test('the closed offer keeps no private text for the owner', () => {
  pm.expect(view.actions).to.deep.equal([]);
  pm.expect(pm.response.text()).to.not.include('Приватна причина');
});
