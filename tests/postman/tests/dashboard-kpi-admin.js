const tiles = ['candidates', 'openVacancies', 'interviews', 'startedThisMonth'];
pm.test('every tile is a non-negative integer', () => {
  const body = pm.response.json();
  pm.expect(Object.keys(body).sort()).to.eql([...tiles].sort());
  tiles.forEach((tile) => {
    pm.expect(Number.isInteger(body[tile])).to.equal(true);
    pm.expect(body[tile]).to.be.at.least(0);
  });
});
