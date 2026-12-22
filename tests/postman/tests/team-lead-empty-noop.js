const vacancy = pm.response.json();
pm.test('an already empty Team Lead does not bump the version', () => {
  pm.expect(vacancy.teamLead).to.equal(null);
  pm.expect(vacancy.version).to.equal(
    Number(pm.collectionVariables.get('team_c_version')),
  );
});
