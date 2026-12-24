const user = pm.response.json();
pm.test('Head Recruiter may hold the invite right', () => {
  pm.expect(user.inviteRight.pairs.map((p) => p.role)).to.deep.equal([
    'RECRUITER',
  ]);
});
pm.collectionVariables.set('invite_head_version', user.version);
pm.collectionVariables.set(
  'invite_head_enabled',
  String(user.inviteRight.enabled),
);
