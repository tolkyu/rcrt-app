const { canDelete, version } = pm.response.json();
pm.test('the Head Recruiter may delete from the card', () => {
  pm.expect(canDelete).to.equal(true);
});
pm.collectionVariables.set('candidate_busy_version', version);
