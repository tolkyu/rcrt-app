pm.test('an empty result, not an error', () => {
  pm.expect(pm.response.json()).to.deep.equal({
    candidates: [],
    vacancies: [],
  });
});
