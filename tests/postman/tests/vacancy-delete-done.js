pm.test('the answer names the deleted vacancy', () => {
  pm.expect(pm.response.json()).to.eql({
    id: pm.collectionVariables.get('vacancy_delete_id'),
  });
});
