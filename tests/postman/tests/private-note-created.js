const n = pm.response.json();
pm.test('new note at version 1', () => {
  pm.expect(n.version).to.equal(1);
});
pm.collectionVariables.set('private_note_id', n.id);
