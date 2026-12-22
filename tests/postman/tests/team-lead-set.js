const vacancy = pm.response.json();
pm.test('the Team Lead follows the request with one version bump', () => {
  if (pm.info.requestName.includes('removes the Team Lead'))
    pm.expect(vacancy.teamLead).to.equal(null);
  else
    pm.expect(vacancy.teamLead.id).to.equal(
      pm.collectionVariables.get('team_tl_crypto_id'),
    );
  pm.expect(vacancy.version).to.equal(
    Number(pm.collectionVariables.get('team_c_version')) + 1,
  );
  pm.expect(vacancy.canSetTeamLead).to.equal(true);
});
pm.collectionVariables.set('team_c_version', vacancy.version);
