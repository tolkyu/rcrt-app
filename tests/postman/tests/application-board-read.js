const body = pm.response.json();
const columns = body.columns || [body];
pm.test('Board columns and card data stay bounded and contact-free', () => {
  if (body.columns)
    pm.expect(columns.map((column) => column.stage)).to.eql([
      'NEW',
      'IN_WORK',
      'SUBMITTED_TO_TL',
      'TL_INTERVIEW',
      'POLYGRAPH',
      'OFFER',
      'PROBATION',
    ]);
  for (const column of columns) {
    pm.expect(column.count).to.be.at.least(0).and.at.most(1000);
    pm.expect(column.items.length).to.be.at.most(20);
    for (const card of column.items) {
      pm.expect(card.stage).to.eql(column.stage);
      pm.expect(Object.keys(card).sort()).to.eql(
        [
          'id',
          'version',
          'stage',
          'candidate',
          'vacancy',
          'owner',
          'stageEnteredAt',
          'tlDecision',
          'isOwner',
          'actions',
        ].sort(),
      );
      pm.expect(Object.keys(card.candidate).sort()).to.eql(
        ['id', 'fullName', 'initials'].sort(),
      );
      pm.expect(card.version).to.be.at.least(1);
    }
  }
});
