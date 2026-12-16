pm.test(
  'a match the caller may not read is the same empty answer as no match',
  () => {
    pm.expect(pm.response.json()).to.deep.equal({ items: [], exact: null });
  },
);
