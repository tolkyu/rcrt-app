const body = pm.response.json();
pm.test(
  'an exact key answers first, with the readable holder and no panel items',
  () => {
    pm.expect(body.items).to.deep.equal([]);
    pm.expect(body.exact.match).to.equal('VISIBLE');
    pm.expect(body.exact.candidateId).to.match(/^[0-9a-f-]{36}$/);
  },
);
pm.test('no contact field is returned', () => {
  pm.expect(pm.response.text()).to.not.match(/example\.com|@/);
});
