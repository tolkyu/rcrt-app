const { items, nextCursor } = pm.response.json();
pm.test('the whole Гемблінг vertical in one page, no Крипто candidate', () => {
  pm.expect(nextCursor).to.equal(null);
  const names = items.map((c) => c.fullName);
  pm.expect(names).to.include('Світлана Павленко');
  pm.expect(names).to.include('Андрій Мельник');
  pm.expect(names).to.not.include('Богдана Остапенко');
  pm.expect(names).to.not.include('Мар’яна Яценко');
  pm.expect(names).to.not.include('Степан Коваль');
});
pm.test('status is sent and the pool is marked', () => {
  items.forEach((c) => pm.expect(c.status).to.be.oneOf(['ACTIVE', 'POOL']));
  const pool = items.filter((c) => c.status === 'POOL').map((c) => c.fullName);
  pm.expect(pool).to.include('Катерина Бойко');
});
pm.test('a row carries no contact data', () => {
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
        'status',
        'tags',
      ]),
  );
  pm.expect(pm.response.text()).to.not.match(/example\.com|@/);
});
const named = (name) => items.find((c) => c.fullName === name);
pm.collectionVariables.set('candidate_ihor_id', named('Ігор Бондаренко').id);
pm.collectionVariables.set('candidate_routed_id', named('Роман Сидоренко').id);
pm.collectionVariables.set('candidate_flag_id', named('Владислав Гончар').id);
