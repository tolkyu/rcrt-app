pm.test(
  'a holder the caller may not read is the neutral HIDDEN answer without an id',
  () => {
    pm.expect(pm.response.json()).to.deep.equal({
      items: [],
      exact: { match: 'HIDDEN' },
    });
  },
);
