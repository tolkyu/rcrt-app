pm.test('Admin receives the latest attempt and its revision list', () => {
  const body = pm.response.json();
  pm.expect(body.attempts).to.be.an('array');
  pm.expect(body.attempts.length).to.be.greaterThan(0);
  pm.expect(body.latest).to.eql(body.attempts[0]);
  pm.expect(body.latest.revisions).to.be.an('array');
});
