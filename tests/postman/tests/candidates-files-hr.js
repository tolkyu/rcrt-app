const files = pm.response.json();
pm.test('HR may read the list but not upload', () => {
  pm.expect(files.canUpload).to.equal(false);
  pm.expect(files.cvVersions).to.be.an('array');
});
