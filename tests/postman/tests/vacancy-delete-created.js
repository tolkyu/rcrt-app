const vacancy = pm.response.json();
pm.collectionVariables.set('vacancy_delete_id', vacancy.id);
pm.collectionVariables.set('vacancy_delete_version', vacancy.version);
pm.test('the throwaway vacancy is OPEN and offers delete', () => {
  pm.expect(vacancy.status).to.equal('OPEN');
  pm.expect(vacancy.canDelete).to.equal(true);
});
