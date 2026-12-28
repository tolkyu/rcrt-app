const view = pm.response.json();
pm.test('the no-show reason and comment', () => {
  pm.expect(view.probation).to.equal(null);
  pm.expect(view.reason.code).to.equal('FIRST_DAY_NO_SHOW');
  pm.expect(view.comment).to.equal('Перевірка API: не вийшов');
});
