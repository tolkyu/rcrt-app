const view = pm.response.json();
pm.test('the draft terms and the range warning are shown', () => {
  pm.expect(view.state).to.equal('DRAFT');
  pm.expect(view.versions[0].terms.amountMinor).to.equal('350000');
  pm.expect(view.warnings).to.include('SALARY_OUTSIDE_RANGE');
  pm.expect(view.actions).to.include('EDIT');
});
pm.collectionVariables.set('offer_id', view.versions[0].id);
pm.collectionVariables.set('offer_first_id', view.versions[0].id);
