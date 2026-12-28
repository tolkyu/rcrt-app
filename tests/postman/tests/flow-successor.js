const card = pm.response.json();
const next = card.applications.find((a) => a.stage === 'SUBMITTED_TO_TL');
pm.test(
  'the finished hand-over routed the candidate to the next Team Lead',
  () => {
    pm.expect(card.applications).to.have.length(2);
    pm.expect(next.vacancy.id).to.equal(
      pm.collectionVariables.get('flow_vac_b'),
    );
    pm.expect(next.routedFromApplicationId).to.equal(
      pm.collectionVariables.get('flow_app'),
    );
  },
);
pm.collectionVariables.set('flow_next', next.id);
pm.collectionVariables.set('flow_next_ver', next.version);
