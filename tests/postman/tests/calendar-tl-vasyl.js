const { items, truncated } = pm.response.json();
pm.test(
  'only interviews the Team Lead takes part in, with no contact fields',
  () => {
    pm.expect(truncated).to.equal(false);
    pm.expect(items.length).to.be.above(0);
    items.forEach((item) => {
      pm.expect(item).to.not.have.any.keys(
        'email',
        'phone',
        'telegram',
        'salary',
      );
      pm.expect(item.status).to.not.equal('CANCELLED');
    });
    pm.expect(pm.response.text()).to.not.match(/example\.com|@demo/);
  },
);
pm.collectionVariables.set('calendarInterviewId', items[0].interviewId);
