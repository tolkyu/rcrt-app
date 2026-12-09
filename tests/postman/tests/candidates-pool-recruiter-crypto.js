const { items } = pm.response.json();
const names = items.map((c) => c.fullName);
pm.test('only his own vertical pool, never a Гемблінг candidate', () => {
  pm.expect(names).to.include('Микита Журавель');
  pm.expect(names).to.not.include('Катерина Бойко');
  pm.expect(names).to.not.include('Владислав Гончар');
  items.forEach((c) => pm.expect(c.status).to.eql('POOL'));
});
