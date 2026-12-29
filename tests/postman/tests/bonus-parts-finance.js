const { items } = pm.response.json();
pm.test('Finance gets no card, application or vacancy id', () => {
  pm.expect(items.length).to.be.above(0);
  pm.expect(items.filter((item) => item.link)).to.deep.equal([]);
  pm.expect(JSON.stringify(items)).to.not.match(
    /candidateId|applicationId|vacancyId/,
  );
});
