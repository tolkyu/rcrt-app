const page = pm.response.json();
pm.test('the Team Lead finds the own seeded vacancy', () => {
  pm.expect(page.items.map((v) => v.number)).to.deep.equal(['V-0001']);
});
pm.collectionVariables.set('vacancy_team_lead_own_id', page.items[0].id);
