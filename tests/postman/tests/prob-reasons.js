pm.test('the probation reasons include leaving and other', () => {
  const codes = pm.response.json().items.map((r) => r.code);
  pm.expect(codes).to.include.members([
    'PROBATION_REQUIREMENTS_NOT_MET',
    'LEFT_VOLUNTARILY',
    'OTHER',
  ]);
});
