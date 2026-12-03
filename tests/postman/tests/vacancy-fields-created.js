const vacancy = pm.response.json();
pm.collectionVariables.set('vacancy_fields_id', vacancy.id);
pm.collectionVariables.set('vacancy_fields_version', vacancy.version);
pm.test('operational fixture is OPEN', () => {
  pm.expect(vacancy.status).to.equal('OPEN');
});
