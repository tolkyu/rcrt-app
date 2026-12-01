const { items, nextCursor } = pm.response.json();
pm.test('events of his one application only', () => {
  pm.expect(nextCursor).to.equal(null);
  pm.expect(items.length).to.be.greaterThan(0);
  pm.expect(new Set(items.map((e) => e.applicationId)).size).to.equal(1);
});
pm.test('newest first, ties never reorder', () => {
  const times = items.map((e) => e.occurredAt);
  pm.expect(times).to.deep.equal([...times].sort().reverse());
});
pm.test('no comment text and no field value reaches the timeline', () => {
  pm.expect(pm.response.text()).to.not.match(
    /Потрібен більший досвід|"comment"|"reason"/,
  );
});
