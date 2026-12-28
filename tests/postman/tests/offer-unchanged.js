pm.test('the replay writes nothing', () => {
  pm.expect(pm.response.json().version).to.equal(
    Number(pm.collectionVariables.get('flow_ver')),
  );
});
