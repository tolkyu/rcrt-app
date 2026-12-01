const { items } = pm.response.json();
const names = items.map((c) => c.fullName);
pm.test('only Крипто candidates, with the transferred one', () => {
  pm.expect(names).to.include.members([
    'Богдана Остапенко',
    'Мар’яна Яценко',
    'Микита Журавель',
  ]);
  pm.expect(names).to.not.include('Світлана Павленко');
  pm.expect(names).to.not.include('Ігор Бондаренко');
});
pm.test('status is sent for his own candidates', () => {
  items.forEach((c) => pm.expect(c.status).to.be.oneOf(['ACTIVE', 'POOL']));
});
pm.collectionVariables.set(
  'candidate_transferred_id',
  items.find((c) => c.fullName === 'Мар’яна Яценко').id,
);
