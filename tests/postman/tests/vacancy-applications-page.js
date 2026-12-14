const page = pm.response.json();
pm.test('a bounded contact-free page with no hidden totals', () => {
  pm.expect(Object.keys(page).sort()).to.deep.equal(['items', 'nextCursor']);
  pm.expect(page.items.length).to.be.at.most(25);
  if (page.nextCursor !== null) {
    pm.expect(page.nextCursor).to.match(/^[A-Za-z0-9_-]{1,160}$/);
  }
  for (const row of page.items) {
    const keys = ['candidate', 'id', 'lastActivityAt', 'owner', 'stage'];
    if (row.stage === 'PROBATION') keys.push('probation');
    pm.expect(Object.keys(row).sort()).to.deep.equal(keys.sort());
    pm.expect(Object.keys(row.candidate).sort()).to.deep.equal([
      'fullName',
      'id',
      'number',
    ]);
    pm.expect(Object.keys(row.owner).sort()).to.deep.equal([
      'fullName',
      'id',
      'isActive',
    ]);
  }
});
