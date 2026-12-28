const saved = pm.response.json();
const paragraph = (text) => ({
  type: 'paragraph',
  content: [{ type: 'text', text }],
});
const template = saved ?? {
  version: 0,
  companyName: '',
  signerTitle: 'Керівник HR',
  body: {
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 1 },
        content: [{ type: 'text', text: 'Пропозиція про роботу' }],
      },
      paragraph('Вітаємо, {{ПІБ кандидата}}!'),
      paragraph('Пропонуємо вам посаду «{{посада}}».'),
      {
        type: 'bulletList',
        content: [
          'Зарплата: {{зарплата}} {{валюта}} ({{брутто/нетто}}) за {{період}}',
          'Дата виходу: {{дата виходу}}',
          'Випробувальний термін: {{випробувальний термін}}',
        ].map((text) => ({ type: 'listItem', content: [paragraph(text)] })),
      },
      paragraph('{{додаткові умови}}'),
      paragraph(
        'Пропозиція від {{дата листа}} дійсна до {{дійсна до}} включно. Будь ласка, повідомте нам про своє рішення до цієї дати.',
      ),
      paragraph('Будемо раді працювати разом!'),
    ],
  },
};
pm.collectionVariables.set('offer_tpl_prev', String(template.version));
pm.collectionVariables.set('offer_tpl_body', JSON.stringify(template.body));
pm.collectionVariables.set(
  'offer_tpl_company',
  JSON.stringify(template.companyName),
);
pm.collectionVariables.set(
  'offer_tpl_title',
  JSON.stringify(template.signerTitle),
);
