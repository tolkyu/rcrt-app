const template = pm.response.json();
pm.test('the template version grows by one', () => {
  pm.expect(template.version).to.equal(
    Number(pm.collectionVariables.get('offer_tpl_prev')) + 1,
  );
});
pm.collectionVariables.set('offer_tpl_ver', String(template.version));
