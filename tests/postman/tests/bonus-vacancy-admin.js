const bonus = pm.response.json();
pm.test('the override is the effective amount', () => {
  pm.expect(bonus.source).to.equal('VACANCY');
  pm.expect(bonus.terms).to.deep.equal({
    amountMinor: '200000',
    scheme: 'SPLIT_30_70',
  });
  pm.expect(bonus.editing).to.include({ override: true, correction: true });
  pm.expect(bonus.nextChangeFrom).to.be.a('string');
});
