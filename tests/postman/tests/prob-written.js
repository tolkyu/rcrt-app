const app = pm.response.json();
const x = ['a', 'b', 'c'].find(
  (letter) => pm.variables.get(`prob_${letter}_app`) === app.id,
);
pm.test('the version grows', () => {
  pm.expect(app.version).to.be.above(
    Number(pm.collectionVariables.get(`prob_${x}_ver`)),
  );
});
pm.collectionVariables.set(
  `prob_${x}_prev`,
  pm.collectionVariables.get(`prob_${x}_ver`),
);
pm.collectionVariables.set(`prob_${x}_ver`, app.version);
