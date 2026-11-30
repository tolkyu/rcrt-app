const options = pm.response.json();
pm.test('one vertical, two owners and the Team Lead’s own vacancy', () => {
  pm.expect(options.verticals).to.have.length(1);
  pm.expect(options.verticals[0].name).to.equal('Гемблінг');
  pm.expect(options.owners.map((o) => o.fullName)).to.have.members([
    'Марія Шевченко',
    'Андрій Бондар',
  ]);
  pm.expect(options.vacancies).to.have.length(1);
});
