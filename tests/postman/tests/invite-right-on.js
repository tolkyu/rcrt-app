const body = pm.response.json();
pm.test('the right is on', () => pm.expect(body.enabled).to.equal(true));
pm.collectionVariables.set('invite_on_version', body.version);
