const { choice } = pm.response.json();
pm.test('a vacancy is offered', () => pm.expect(choice).to.be.an('object'));
pm.collectionVariables.set('routingChoice', JSON.stringify(choice));
