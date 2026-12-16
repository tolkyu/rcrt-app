const { verticals } = pm.response.json();
pm.test('other verticals only, owners with id and name only', () => {
  pm.expect(verticals.length).to.be.above(0);
  for (const vertical of verticals)
    for (const owner of vertical.owners)
      pm.expect(Object.keys(owner).sort()).to.deep.equal(['fullName', 'id']);
  pm.expect(pm.response.text()).to.not.match(/@|"email"|"phone"/);
});
