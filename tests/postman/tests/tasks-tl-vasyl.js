pm.test('only Team Lead kinds, capped, with no contact fields', () => {
  const body = pm.response.json();
  pm.expect(body.total).to.be.within(0, 99);
  body.items.forEach((item) => {
    pm.expect([
      'TL_DECISION',
      'TL_RECORDED',
      'ENTER_RESULT',
      'CONFIRM_TIME',
      'REVIEW_TIME',
      'RESULT_RECORDED',
      'MENTION',
      'PROBATION_ENDING',
      'PROBATION_OVERDUE',
    ]).to.include(item.kind);
    pm.expect(item.source).to.equal('SYSTEM');
    pm.expect(item).to.not.have.any.keys('email', 'phone', 'telegram');
  });
});
