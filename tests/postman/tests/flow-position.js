const position = pm.response.json();
pm.collectionVariables.set('flow_position', position.id);
pm.collectionVariables.set('flow_position_ver', position.version);
