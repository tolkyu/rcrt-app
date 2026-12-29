const { items } = pm.response.json();
const seeded = items.find((v) => v.teamLead?.fullName === 'Василь Мороз');
pm.test('a seeded vacancy names the Team Lead for the run', () => {
  pm.expect(seeded, 'Василь Мороз').to.be.an('object');
});
pm.collectionVariables.set('bonus_team_lead_id', seeded.teamLead.id);
