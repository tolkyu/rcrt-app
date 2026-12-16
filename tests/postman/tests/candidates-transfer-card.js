const card = pm.response.json();
pm.test('the card shows the new owner and a version one higher', () => {
  pm.expect(card.version).to.equal(2);
  pm.expect(card.owner.id).to.equal('fd36a2f7-d372-43dd-ab39-96267b860eff');
});
