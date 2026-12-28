pm.test('a PDF comes back', () => {
  pm.expect(pm.response.headers.get('Content-Type')).to.equal(
    'application/pdf',
  );
  pm.expect(pm.response.stream.slice(0, 5).toString()).to.equal('%PDF-');
});
