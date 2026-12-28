const vacancy = pm.response.json();
pm.collectionVariables.set('flow_vac_a', vacancy.id);
pm.collectionVariables.set('flow_vac_a_ver', vacancy.version);
