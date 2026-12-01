const { items } = pm.response.json();
const names = items.map((c) => c.fullName);
pm.test('submitted candidates only, ended applications included', () => {
  pm.expect(names).to.include.members([
    'Ігор Бондаренко',
    'Ольга Ковальчук',
    'Роман Сидоренко',
  ]);
  pm.expect(names).to.not.include('Андрій Мельник');
  pm.expect(names).to.not.include('Артем Кузьменко');
  pm.expect(names).to.not.include('Мар’яна Яценко');
});
pm.test('no status and no contact data in any row', () => {
  items.forEach((c) =>
    pm
      .expect(Object.keys(c).sort())
      .to.deep.equal([
        'applications',
        'currentCompany',
        'currentTitle',
        'fullName',
        'id',
        'lastActivityAt',
        'owner',
        'publicNo',
        'sourceChannel',
        'tags',
      ]),
  );
  pm.expect(pm.response.text()).to.not.match(/example\.com|@/);
});
pm.test('the candidate on probation shows the day marker', () => {
  const ihor = items.find((c) => c.fullName === 'Ігор Бондаренко');
  pm.expect(ihor.applications).to.have.length(1);
  pm.expect(ihor.applications[0].stage).to.equal('PROBATION');
  pm.expect(ihor.applications[0].probation.day).to.be.a('number');
});
pm.test(
  'the routed candidate shows no application of the other Team Lead',
  () => {
    const routed = items.find((c) => c.fullName === 'Роман Сидоренко');
    pm.expect(routed.applications).to.deep.equal([]);
  },
);
