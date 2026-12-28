const page = pm.response.json();
pm.test('a bounded contact-free history page', () => {
  pm.expect(Object.keys(page).sort()).to.deep.equal(['items', 'nextCursor']);
  pm.expect(page.items.length).to.be.within(1, 30);
  const times = page.items.map((item) => item.occurredAt);
  pm.expect(times).to.deep.equal([...times].sort().reverse());
  for (const item of page.items) {
    pm.expect(item.type).to.match(
      /^(?:(?:vacancy|application)\.[a-z_]+|probation\.(?:started|passed|failed|corrected|reopened))$/,
    );
    const isApplication = !item.type.startsWith('vacancy.');
    pm.expect('candidate' in item).to.equal(isApplication);
    if (isApplication && item.candidate !== null) {
      pm.expect(Object.keys(item.candidate).sort()).to.deep.equal([
        'applicationId',
        'fullName',
        'id',
      ]);
    }
  }
});
