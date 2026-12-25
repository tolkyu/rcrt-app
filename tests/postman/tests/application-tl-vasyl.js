const application = pm.response.json();
pm.test(
  'the Team Lead application on probation: no sub-state, no action, no on-behalf',
  () => {
    pm.expect(application.stage).to.equal('PROBATION');
    pm.expect(application.subState).to.equal(null);
    pm.expect(application.onBehalf).to.equal(false);
    pm.expect(application.actions).to.deep.equal([]);
    pm.expect(application.blocked).to.deep.equal([]);
    pm.expect(application.overdue).to.equal(false);
    pm.expect(application.teamLeadName).to.equal(null);
  },
);
pm.test(
  'the key set is the documented one, with no contact or comment key',
  () => {
    pm.expect(Object.keys(application).sort()).to.deep.equal(
      [
        'actions',
        'blocked',
        'canManageInterview',
        'candidateId',
        'canReject',
        'canReactivate',
        'canWithdraw',
        'closedAt',
        'decidedAt',
        'id',
        'interview',
        'meetLinkStored',
        'onBehalf',
        'overdue',
        'owner',
        'probation',
        'reachedStage',
        'screening',
        'stage',
        'stageEnteredAt',
        'subState',
        'teamLeadName',
        'vacancy',
        'version',
        'verticalId',
      ].sort(),
    );
    pm.expect(pm.response.text()).to.not.match(
      /"comment"|"reasonCode"|"contacts"|"email"|"phone"/,
    );
  },
);
