const view = pm.response.json();
pm.test('the end date is the planned one', () => {
  pm.expect(view.probation.status).to.equal('PASSED');
  pm.expect(view.probation.actualEndDate).to.equal(
    pm.variables.get('prob_b_end'),
  );
});
