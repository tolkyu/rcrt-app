const { items } = pm.response.json();
pm.test('another author never appears', () => {
  const ids = items.map((note) => note.id);
  pm.expect(ids).to.not.include(pm.collectionVariables.get('private_note_id'));
});
