const clone = pm.response.json();
pm.test(
  'a clone is a private draft of the caller with the source fields only',
  () => {
    pm.expect(clone.status).to.equal('DRAFT');
    pm.expect(clone.id).to.not.equal(
      pm.collectionVariables.get('vacancy_gambling_id'),
    );
    pm.expect(clone.openedAt).to.equal(null);
    pm.expect(clone.priority).to.equal('NORMAL');
    pm.expect(clone.teamLead).to.equal(null);
    pm.expect(clone.recruiterInitiated).to.equal(true);
    pm.expect(clone.version).to.equal(1);
  },
);
pm.collectionVariables.set('vacancy_clone_id', clone.id);
