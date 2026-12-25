const c = pm.response.json();
pm.test('own new comment at version 1', () => {
  pm.expect(c.version).to.equal(1);
  pm.expect(c.edited).to.equal(false);
  pm.expect(c.canEdit).to.equal(true);
});
pm.collectionVariables.set('comment_id', c.id);
