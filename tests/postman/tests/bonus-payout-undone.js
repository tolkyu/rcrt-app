const { items } = pm.response.json();
pm.test('the selected part becomes EARNED', () => {
  pm.expect(items).to.have.lengthOf(1);
  pm.expect(items[0].id).to.equal(
    pm.collectionVariables.get('bonus_payout_part_id'),
  );
  pm.expect(items[0].state).to.equal('EARNED');
  pm.expect(JSON.stringify(items)).not.to.match(
    /candidateId|applicationId|vacancyId|reason/,
  );
});
