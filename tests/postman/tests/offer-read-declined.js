const view = pm.response.json();
pm.test('the decline comment is shown to HR', () => {
  pm.expect(view.state).to.equal('DECLINED');
  pm.expect(view.versions[0].decline).to.deep.equal({
    reasonCode: 'SALARY_MISMATCH',
    comment: 'Приватна причина відмови',
  });
});
