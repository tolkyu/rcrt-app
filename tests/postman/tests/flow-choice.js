const { choice } = pm.response.json();
pm.test('the first Team Lead in the order is offered', () => {
  pm.expect(choice.vacancyId).to.equal(
    pm.collectionVariables.get('flow_vac_a'),
  );
});
pm.collectionVariables.set('flow_choice', choice.vacancyId);
