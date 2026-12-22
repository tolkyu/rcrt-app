const application = pm.response.json();
pm.test('the ended application of the first Team Lead', () => {
  pm.expect(application.stage).to.equal('REJECTED');
  pm.expect(application.reachedStage).to.equal('SUBMITTED_TO_TL');
  pm.expect(application.closedAt).to.be.a('string');
  pm.expect(application.subState).to.equal(null);
  pm.expect(application.actions).to.be.an('array');
});
pm.test('the decline comment and reason never leave the server', () => {
  pm.expect(pm.response.text()).to.not.match(
    /Потрібен більший досвід|TL_DECLINED_PROFILE|"comment"|"reasonCode"/,
  );
});
pm.test(
  'screening is readable for the Head Recruiter and empty in the seed',
  () => {
    pm.expect(application).to.have.property('screening', null);
  },
);
