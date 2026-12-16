const { items, exact } = pm.response.json();
pm.test('a partial match is no exact duplicate', () => {
  pm.expect(exact).to.equal(null);
});
pm.test(
  'the readable candidate is listed once, matched on the email local part',
  () => {
    pm.expect(items).to.have.lengthOf(1);
    pm.expect(items[0].fullName).to.equal('Ігор Бондаренко');
    pm.expect(items[0].matchedOn).to.deep.equal(['EMAIL']);
  },
);
pm.test('no contact field is returned', () => {
  pm.expect(Object.keys(items[0]).sort()).to.deep.equal([
    'currentCompany',
    'currentTitle',
    'fullName',
    'id',
    'matchedOn',
  ]);
  pm.expect(pm.response.text()).to.not.match(/example\.com|@/);
});
