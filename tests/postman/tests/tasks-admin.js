pm.test('only silent Team Lead items, capped, with no contact fields', () => {
  const body = pm.response.json();
  pm.expect(Object.keys(body).sort()).to.eql(['items', 'total']);
  pm.expect(body.total).to.be.within(0, 99);
  pm.expect(body.items.length).to.be.at.most(99);
  body.items.forEach((item) => {
    pm.expect(item.kind).to.equal('TL_SILENT');
    pm.expect(item.source).to.equal('SYSTEM');
    pm.expect(item).to.not.have.any.keys('email', 'phone', 'telegram');
  });
});
