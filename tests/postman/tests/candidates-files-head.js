const files = pm.response.json();
pm.test('the Head Recruiter may upload', () => {
  pm.expect(files.canUpload).to.equal(true);
});
pm.test('versions carry no URL and no storage key', () => {
  pm.expect(files.cvVersions).to.be.an('array');
  pm.expect(JSON.stringify(files)).to.not.match(/https?:|storage|token/i);
});
