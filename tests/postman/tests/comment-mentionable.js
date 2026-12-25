const { items } = pm.response.json();
pm.test('at most 10 people with id, name and role only', () => {
  pm.expect(items.length).to.be.at.most(10);
  for (const item of items)
    pm.expect(Object.keys(item).sort()).to.eql(['fullName', 'role', 'userId']);
});
