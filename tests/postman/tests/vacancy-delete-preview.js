const preview = pm.response.json();
pm.collectionVariables.set('vacancy_delete_baseline', preview.baseline);
pm.test('a vacancy without applications lists none', () => {
  pm.expect(preview.applications).to.eql([]);
  pm.expect(preview.vacancyVersion).to.equal(
    Number(pm.collectionVariables.get('vacancy_delete_version')),
  );
});
pm.test('the preview carries an opaque baseline', () => {
  pm.expect(preview.baseline).to.be.a('string').and.not.equal('');
});
pm.test('the system reason is not offered', () => {
  const codes = preview.rejectionReasons.map((reason) => reason.code);
  pm.expect(codes).to.not.include('VACANCY_DELETED');
  pm.expect(codes).to.include('OTHER');
});
pm.test('the preview lists the move targets', () => {
  pm.expect(preview.moveTargets).to.be.an('array');
});
