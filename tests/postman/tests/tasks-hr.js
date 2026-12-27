pm.test('HR gets only polygraph tasks', () => {
  const { items, total } = pm.response.json();
  pm.expect(items.length).to.eql(total);
  items.forEach((item) => pm.expect(item.kind).to.match(/^POLYGRAPH_/));
});
