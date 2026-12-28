const view = pm.response.json();
pm.collectionVariables.set('prob_a_ver', view.applicationVersion);
pm.collectionVariables.set('prob_a_prev', view.applicationVersion);
const actions = view.actions.map((a) => a.action);
pm.test('the Team Lead may pass and fail now', () => {
  pm.expect(view.probation.status).to.equal('ACTIVE');
  pm.expect(view.probation.progress.phase).to.equal('RUNNING');
  pm.expect(actions).to.deep.equal(['pass', 'fail']);
  pm.expect(view.actions[0].disabledFrom).to.equal(null);
});
