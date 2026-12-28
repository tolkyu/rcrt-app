const view = pm.response.json();
pm.test('the failure keeps its reason and comment', () => {
  pm.expect(view.probation.status).to.equal('FAILED');
  pm.expect(view.reason.code).to.equal('PROBATION_REQUIREMENTS_NOT_MET');
  pm.expect(view.comment).to.equal('Перевірка API');
});
