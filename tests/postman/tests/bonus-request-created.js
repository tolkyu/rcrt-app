pm.collectionVariables.set('bonus_request_id', pm.response.json().id);
pm.test('the request is pending', () =>
  pm.expect(pm.response.json().status).to.equal('PENDING'),
);
