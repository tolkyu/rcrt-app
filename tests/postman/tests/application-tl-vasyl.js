const application = pm.response.json();
pm.test(
  'the Team Lead application on probation: no sub-state, no action, no on-behalf',
  () => {
    pm.expect(application.stage).to.equal('PROBATION');
    pm.expect(application.subState).to.equal(null);
    pm.expect(application.onBehalf).to.equal(false);
    pm.expect(application.actions).to.deep.equal([]);
  },
);
pm.test(
  'the key set is the documented one, with no contact or comment key',
  () => {
    pm.expect(Object.keys(application).sort()).to.deep.equal(
      [
        'actions',
        'candidateId',
        'canReject',
        'canWithdraw',
        'closedAt',
        'id',
        'meetLinkStored',
        'onBehalf',
        'owner',
        'probation',
        'reachedStage',
        'screening',
        'stage',
        'stageEnteredAt',
        'subState',
        'vacancy',
        'version',
      ].sort(),
    );
    pm.expect(pm.response.text()).to.not.match(
      /"comment"|"reasonCode"|"contacts"|"email"|"phone"/,
    );
  },
);
