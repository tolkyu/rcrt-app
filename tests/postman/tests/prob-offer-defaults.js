const view = pm.response.json();
pm.collectionVariables.set('prob_days', view.defaults.probationDays);
pm.collectionVariables.set('prob_c_ver', view.applicationVersion);
pm.collectionVariables.set('prob_c_prev', view.applicationVersion);
