const card = pm.response.json();
pm.test(
  'no contact, status or flag key in the JSON or anywhere in the text',
  () => {
    pm.expect(Object.keys(card).sort()).to.deep.equal([
      'applications',
      'canAddToVacancy',
      'canClearFormerEmployee',
      'canDelete',
      'canEdit',
      'canMerge',
      'canSetFormerEmployee',
      'canSubmitToPosition',
      'canTransfer',
      'currentCompany',
      'currentTitle',
      'expectedSalary',
      'fullName',
      'id',
      'lastActivityAt',
      'linkedinUrl',
      'location',
      'owner',
      'photoFileId',
      'portfolioUrls',
      'publicNo',
      'sourceChannel',
      'tags',
      'version',
      'verticalId',
    ]);
    const withoutInterviewStatus = {
      ...card,
      applications: card.applications.map(({ interview, ...rest }) => ({
        ...rest,
        ...(interview && {
          interview: Object.fromEntries(
            Object.entries(interview).filter(([key]) => key !== 'status'),
          ),
        }),
      })),
    };
    pm.expect(JSON.stringify(withoutInterviewStatus)).to.not.match(
      /example\.com|\+38000|demo_cand_|"contacts"|"email"|"phone"|"telegram"|"status"|"formerEmployee"|"formerEmployeeLeftOn"|"createdAt"/,
    );
  },
);
pm.test(
  'LinkedIn link and salary expectation are shown to a Team Lead (D139)',
  () => {
    pm.expect(card.linkedinUrl).to.match(/^https:\/\/linkedin\.com\/in\//);
    pm.expect(card.expectedSalary).to.deep.equal({
      amountMinor: '300000',
      currency: 'USD',
    });
  },
);
pm.test('his one application, on probation', () => {
  pm.expect(card.applications).to.have.length(1);
  pm.expect(card.applications[0].stage).to.equal('PROBATION');
  pm.expect(card.applications[0].reachedStage).to.equal('PROBATION');
  pm.expect(card.applications[0].closedAt).to.equal(null);
  pm.expect(card.applications[0].probation.length).to.equal(90);
  pm.expect(card.applications[0].probation.day).to.be.a('number');
});
pm.test('a Team Lead may not edit (D159) or add to a vacancy', () => {
  pm.expect(card.canEdit).to.equal(false);
  pm.expect(card.canAddToVacancy).to.equal(false);
});
