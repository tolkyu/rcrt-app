pm.test('the request is pending', () =>
  pm.expect(pm.response.json().status).to.equal('PENDING'),
);
