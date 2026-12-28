pm.test('no salary and no private offer text', () => {
  const text = pm.response.text();
  for (const secret of ['350000', '360000', 'Приватна причина'])
    pm.expect(text).to.not.include(secret);
});
