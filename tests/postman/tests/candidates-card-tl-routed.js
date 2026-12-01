const card = pm.response.json();
pm.test(
  'only his ended application, with no link to the next Team Lead',
  () => {
    pm.expect(card.applications).to.have.length(1);
    pm.expect(card.applications[0].stage).to.equal('REJECTED');
    pm.expect(card.applications[0].reachedStage).to.equal('SUBMITTED_TO_TL');
    pm.expect(card.applications[0].closedAt).to.be.a('string');
    pm.expect(card.applications[0]).to.not.have.property(
      'routedFromApplicationId',
    );
  },
);
pm.test('no status, no contacts', () => {
  pm.expect(card).to.not.have.any.keys('status', 'contacts', 'formerEmployee');
});
