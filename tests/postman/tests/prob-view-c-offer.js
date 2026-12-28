const view = pm.response.json();
pm.collectionVariables.set('prob_c_ver', view.applicationVersion);
pm.collectionVariables.set('prob_c_prev', view.applicationVersion);
const actions = view.actions.map((a) => a.action);
pm.test('the first day is planned for today', () => {
  pm.expect(view.plannedFirstDay).to.equal(pm.variables.get('prob_today'));
  pm.expect(view.probation).to.equal(null);
  pm.expect(actions).to.deep.equal(['confirmFirstDay', 'noShow']);
});
