pm.test('CSV approved header and Excel encoding', () => {
  const csv = pm.response.text();
  pm.expect(Array.from(pm.response.stream.slice(0, 3))).to.deep.equal([
    0xef, 0xbb, 0xbf,
  ]);
  pm.expect(csv).to.include('"Рекрутер";"Кандидат";"Номер кандидата"');
  pm.expect(csv).to.include('\r\n');
  pm.expect(csv).not.to.include('/candidates/');
  pm.expect(pm.response.headers.get('Content-Disposition')).to.match(
    /^attachment; filename="bonuses-\d{4}-\d{2}-\d{2}\.csv"$/,
  );
});
