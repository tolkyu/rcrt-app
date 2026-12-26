pm.test('Head Recruiter receives the neutral polygraph projection', () => {
  const body = pm.response.json();
  pm.expect(body).to.have.keys('latest', 'actions');
  pm.expect(body.latest).to.have.keys(
    'state',
    'scheduledAt',
    'hrName',
    'city',
    'address',
    'directions',
  );
  pm.expect(body.actions).to.eql([]);
});
