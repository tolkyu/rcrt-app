pm.sendRequest(pm.response.json().url, (error, response) => {
  pm.test('the stored letter is a PDF', () => {
    pm.expect(error).to.equal(null);
    pm.expect(response.code).to.equal(200);
    pm.expect(response.stream.slice(0, 5).toString()).to.equal('%PDF-');
  });
});
