const card = pm.response.json();
pm.test(
  'both applications of the routed chain, the later one linked to the earlier',
  () => {
    pm.expect(card.applications).to.have.length(2);
    const [later, earlier] = card.applications;
    pm.expect(later.stage).to.equal('SUBMITTED_TO_TL');
    pm.expect(earlier.stage).to.equal('REJECTED');
    pm.expect(later.routedFromApplicationId).to.equal(earlier.id);
    pm.expect(earlier).to.not.have.property('routedFromApplicationId');
  },
);
pm.test('status, flag and contacts are sent to the Head Recruiter', () => {
  pm.expect(card.status).to.equal('ACTIVE');
  pm.expect(card.formerEmployee).to.equal(false);
  pm.expect(card.contacts).to.have.all.keys('email', 'phone', 'telegram');
});
pm.test('the Head Recruiter may edit (D159)', () => {
  pm.expect(card.canEdit).to.equal(true);
});
