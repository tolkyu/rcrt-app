pm.test('the queue row carries no result, comment, file or address', () => {
  const body = pm.response.json();
  pm.expect(body).to.have.keys('items', 'nextCursor', 'nothingToReview');
  body.items.forEach((item) =>
    pm
      .expect(item)
      .to.have.keys(
        'applicationId',
        'candidateId',
        'candidateName',
        'vacancyNumber',
        'vacancyTitle',
        'state',
        'scheduledAt',
        'hrName',
      ),
  );
});
