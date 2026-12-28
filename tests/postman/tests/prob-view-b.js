const view = pm.response.json();
pm.collectionVariables.set('prob_b_ver', view.applicationVersion);
pm.collectionVariables.set('prob_b_prev', view.applicationVersion);
const actions = view.actions.map((a) => a.action);
pm.test('only the pass is offered after the end', () => {
  pm.expect(view.probation.progress.phase).to.equal('OVERDUE');
  pm.expect(actions).to.deep.equal(['pass']);
});
