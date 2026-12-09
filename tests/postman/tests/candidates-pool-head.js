const { items } = pm.response.json();
const names = items.map((c) => c.fullName);
pm.test('every row is a pool candidate of the vertical', () => {
  pm.expect(items.length).to.be.above(0);
  items.forEach((c) => pm.expect(c.status).to.eql('POOL'));
  pm.expect(names).to.include.members([
    'Катерина Бойко',
    'Владислав Гончар',
    'Денис Григоренко',
    'Олександр Федоренко',
  ]);
});
pm.test(
  'no pool candidate of another vertical and none with an active application',
  () => {
    pm.expect(names).to.not.include('Микита Журавель');
    pm.expect(names).to.not.include('Ігор Бондаренко');
    items.forEach((c) => pm.expect(c.applications).to.eql([]));
  },
);
