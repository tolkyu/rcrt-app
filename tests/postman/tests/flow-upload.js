const intent = pm.response.json();
pm.sendRequest(
  {
    url: intent.uploadUrl,
    method: 'PUT',
    header: { 'Content-Type': intent.contentType },
    body: { mode: 'raw', raw: '%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF' },
  },
  (error, response) => {
    pm.test('the conclusion file is stored', () => {
      pm.expect(error).to.equal(null);
      pm.expect(response.code).to.equal(200);
    });
  },
);
pm.collectionVariables.set('flow_file', intent.fileId);
