const { vacancies } = pm.response.json();
pm.test(
  'only matching vacancies, at most 10, with a V-number and a status',
  () => {
    pm.expect(vacancies.length).to.be.within(1, 10);
    vacancies.forEach((vacancy) => {
      pm.expect(vacancy.title.toLowerCase()).to.include('медіабаєр');
      pm.expect(vacancy.number).to.match(/^V-\d{4,19}$/);
      pm.expect(vacancy.status).to.be.a('string');
    });
  },
);
