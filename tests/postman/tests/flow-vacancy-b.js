const vacancy = pm.response.json();
pm.collectionVariables.set('flow_vac_b', vacancy.id);
pm.collectionVariables.set('flow_vac_b_ver', vacancy.version);
