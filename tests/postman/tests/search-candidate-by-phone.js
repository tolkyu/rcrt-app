const body = pm.response.json();
pm.test('the candidate is found with a name and a position only', () => {
  pm.expect(body.candidates.map((c) => c.fullName)).to.deep.equal([
    'Ігор Бондаренко',
  ]);
  pm.expect(Object.keys(body.candidates[0]).sort()).to.deep.equal([
    'currentCompany',
    'currentTitle',
    'fullName',
    'id',
  ]);
});
pm.test('a phone-like query never looks at vacancies', () => {
  pm.expect(body.vacancies).to.deep.equal([]);
});
