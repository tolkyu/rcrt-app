const { items } = pm.response.json();
pm.test('only Djinni and Telegram candidates of the vertical', () => {
  pm.expect(items.length).to.be.above(0);
  items.forEach((c) =>
    pm.expect(c.sourceChannel).to.be.oneOf(['DJINNI', 'TELEGRAM']),
  );
  pm.expect(items.map((c) => c.fullName)).to.not.include('Богдана Остапенко');
});
