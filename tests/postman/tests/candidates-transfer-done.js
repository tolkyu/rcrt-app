const body = pm.response.json();
pm.test('the answer names the record and the target vertical', () => {
  pm.expect(body.id).to.equal(
    pm.collectionVariables.get('candidate_transfer_id'),
  );
  pm.expect(body.verticalId).to.equal('80f8259e-9952-4cc8-a673-aab0d0f77919');
  pm.expect(Object.keys(body).sort()).to.deep.equal(['id', 'verticalId']);
});
