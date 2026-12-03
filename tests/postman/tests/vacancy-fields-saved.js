const saved = pm.response.json();
pm.test('revision receipt contains no field snapshots', () => {
  pm.expect(Object.keys(saved).sort()).to.deep.equal([
    'id',
    'updatedAt',
    'version',
  ]);
  pm.expect(saved.id).to.equal(pm.collectionVariables.get('vacancy_fields_id'));
  pm.expect(saved.version).to.equal(
    Number(pm.collectionVariables.get('vacancy_fields_version')) + 1,
  );
});
pm.collectionVariables.set('vacancy_fields_version', saved.version);
