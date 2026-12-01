const { items } = pm.response.json();
const names = items.map((c) => c.fullName);
pm.test(
  'only candidates that reached Polygraph in their current vertical, in both verticals',
  () => {
    pm.expect(names).to.include.members([
      'Вікторія Марченко',
      'Тетяна Василенко',
    ]);
    pm.expect(names).to.not.include('Мар’яна Яценко');
    pm.expect(names).to.not.include('Андрій Мельник');
    pm.expect(names).to.not.include('Анна Кравець');
  },
);
pm.test('no status in any row', () => {
  items.forEach((c) => pm.expect(c).to.not.have.property('status'));
});
