const view = pm.response.json();
pm.test('an override pass on the first day', () => {
  pm.expect(view.probation.status).to.equal('PASSED');
  pm.expect(view.probation.actualEndDate).to.equal(
    pm.variables.get('prob_today'),
  );
});
