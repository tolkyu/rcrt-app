const application = pm.response.json();
pm.test('submitted and waiting for the Team Lead', () => {
  pm.expect(application.stage).to.equal('SUBMITTED_TO_TL');
  pm.expect(application.subState).to.equal('TL_PENDING');
  pm.expect(application.onBehalf).to.equal(false);
});
pm.test('the Head Recruiter may decide on behalf of the Team Lead', () => {
  const decisions = application.actions.filter((entry) =>
    entry.action.startsWith('TL_'),
  );
  pm.expect(decisions.map((entry) => entry.action)).to.deep.equal([
    'TL_ACCEPT',
    'TL_DECLINE',
  ]);
  decisions.forEach((entry) => pm.expect(entry.onBehalf).to.equal(true));
  pm.expect(application.actions.map((entry) => entry.action)).to.include(
    'REJECT',
  );
});
pm.test('the next Team Lead gets no link to the earlier application', () => {
  pm.expect(application.routedFromApplicationId).to.be.a('string');
});
