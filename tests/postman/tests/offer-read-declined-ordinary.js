const view = pm.response.json();
pm.test('the reason is shown without the comment', () => {
  pm.expect(view.state).to.equal('DECLINED');
  pm.expect(view.versions[0].decline).to.deep.equal({
    reasonCode: 'SALARY_MISMATCH',
  });
  pm.expect(pm.response.text()).to.not.include('Приватна причина');
});
