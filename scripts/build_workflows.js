// Puts the code from src/ into the n8n workflow files. Run after changing src/: node scripts/build_workflows.js
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const src = (name) => fs.readFileSync(path.join(root, 'src', name), 'utf8').trim();
const checks = src('checks.js').split('// EXPORT')[0].trim();

const ERROR_WORKFLOW_ID = 'invoiceErrors001';
let counter = 0;
const node = (name, type, typeVersion, position, parameters, extra = {}) => ({
  parameters, id: `node-${String(++counter).padStart(2, '0')}`, name, type: `n8n-nodes-base.${type}`, typeVersion, position, ...extra,
});
const code = (name, position, jsCode) => node(name, 'code', 2, position, { jsCode });
const note = (name, position, width, height, color, content) =>
  node(name, 'stickyNote', 1, position, { content, width, height, color });
const table = { __rl: true, mode: 'name', value: 'invoices' };
const escaped = (field) => `${field}.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')`;
const telegram = (name, position, chatId, text, extra) => node(name, 'telegram', 1.2, position, {
  chatId, text, additionalFields: { appendAttribution: false, parse_mode: 'HTML' },
}, { retryOnFail: true, maxTries: 3, waitBetweenTries: 3000, ...extra });
const condition = (id, leftValue, operation, rightValue = '') => ({
  id, leftValue, rightValue, operator: { type: 'string', operation, ...(operation === 'notEmpty' ? { singleValue: true } : {}) },
});
const all = (...conditions) => ({
  options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 3 }, conditions, combinator: 'and',
});
const COLUMNS = {
  fileName: 'string', status: 'string', source: 'string', supplier: 'string', supplierTaxId: 'string', invoiceNumber: 'string',
  issueDate: 'string', currency: 'string', netTotal: 'number', vatTotal: 'number', withheldVat: 'number', payableTotal: 'number',
  problems: 'string', invoiceKey: 'string',
};

const main = {
  id: 'invoiceMain00001',
  name: 'Turkish invoice automation',
  nodes: [
    note('Note: read', [-60, -200], 1340, 760, 7, '## 1. Read the file\ne-Fatura XML is read directly, without AI. PDFs and photos go to Gemini.\n\n**Set up:** choose your Gemini credential in **Ask Gemini**. For Telegram alerts, write your chat ID in **Settings** and choose your bot in **Alert on Telegram**.'),
    note('Note: check', [1300, -200], 900, 760, 5, '## 2. Check it with code\nTax ID digits, KDV rates and amounts, totals, date, and whether the invoice was saved before. The AI only reads. It does not decide.'),
    note('Note: save', [2220, -200], 900, 760, 4, '## 3. Save it, ask a person if needed\nEvery file gets a row in the **invoices** data table with a status: OK, REVIEW or DUPLICATE.'),
    node('Upload invoice', 'formTrigger', 2.6, [0, 200], {
      formTitle: 'Fatura yükle',
      formDescription: 'e-Fatura XML, PDF veya fotoğraf (en fazla 10 MB)',
      formFields: { values: [{ fieldLabel: 'Fatura', fieldType: 'file', multipleFiles: false, acceptFileTypes: '.xml,.pdf,.png,.jpg,.jpeg', requiredField: true }] },
      options: { appendAttribution: false, buttonLabel: 'Gönder', path: 'fatura' },
    }, { webhookId: 'a3b6f7c2-5d1e-4c8a-9f20-6e1b7d4c0a11' }),
    node('Settings', 'set', 3.5, [200, 200], {
      assignments: { assignments: [
        { id: 'set-1', name: 'geminiModel', value: 'gemini-3.8-flash', type: 'string' },
        { id: 'set-2', name: 'telegramChatId', value: '', type: 'string' },
      ] },
      includeOtherFields: true,
      options: { stripBinary: false }, // keep the uploaded file
    }),
    code('Prepare file', [400, 200], src('prepare-file.js')),
    node('Which reader?', 'switch', 3.5, [600, 200], {
      rules: { values: ['xml', 'ai', 'unsupported'].map((route, i) => ({
        conditions: all(condition(`route-${i}`, '={{ $json.route }}', 'equals', route)), renameOutput: true, outputKey: route,
      })) },
      options: {},
    }),
    // On a broken file this node returns nothing, even on its error output. alwaysOutputData passes an empty item on, so the upload is not lost.
    node('Parse XML', 'xml', 1, [820, 40], { dataPropertyName: 'xml', options: {} }, { onError: 'continueRegularOutput', alwaysOutputData: true }),
    code('Map e-Fatura fields', [1080, 40], src('map-xml.js')),
    node('Ask Gemini', 'httpRequest', 4.5, [820, 220], {
      method: 'POST',
      url: '=https://generativelanguage.googleapis.com/v1beta/models/{{ $json.model }}:generateContent',
      authentication: 'predefinedCredentialType', nodeCredentialType: 'googlePalmApi',
      sendBody: true, specifyBody: 'json', jsonBody: '={{ JSON.stringify($json.request) }}',
      options: { timeout: 120000 },
    }, { retryOnFail: true, maxTries: 3, waitBetweenTries: 5000, onError: 'continueErrorOutput' }),
    code('Map AI answer', [1080, 220], src('map-ai.js')),
    node('Mark as unreadable', 'set', 3.5, [1080, 400], {
      assignments: { assignments: [
        { id: 'err-1', name: 'source', value: 'ai', type: 'string' },
        { id: 'err-2', name: 'problem', value: 'Yapay zekâ servisi cevap vermedi', type: 'string' },
      ] },
      options: {},
    }),
    code('Check invoice', [1360, 200], `${checks}\n\n${src('check-invoice.js')}`),
    node('Create table if missing', 'dataTable', 1.1, [1560, 200], {
      resource: 'table', operation: 'create', tableName: table.value,
      columns: { column: Object.entries(COLUMNS).map(([name, type]) => ({ name, type })) },
      options: { createIfNotExists: true },
    }),
    node('Find earlier copy', 'dataTable', 1.1, [1760, 200], {
      resource: 'row', operation: 'get', dataTableId: table, matchType: 'allConditions',
      filters: { conditions: [{ keyName: 'invoiceKey', condition: 'eq', keyValue: "={{ $('Check invoice').first().json.invoiceKey }}" }] },
      returnAll: false, limit: 1,
    }, { alwaysOutputData: true }),
    code('Decide status', [1980, 200], src('decide.js')),
    node('Save invoice', 'dataTable', 1.1, [2280, 200], {
      resource: 'row', operation: 'insert', dataTableId: table,
      columns: {
        mappingMode: 'defineBelow', matchingColumns: [], attemptToConvertTypes: false, convertFieldsToString: false,
        value: Object.fromEntries(Object.keys(COLUMNS).map((name) => [name, `={{ $json.${name} }}`])),
        schema: Object.entries(COLUMNS).map(([id, type]) => ({ id, displayName: id, required: false, defaultMatch: false, display: true, type, readOnly: false, removed: false })),
      },
      options: {},
    }),
    node('Needs a person?', 'if', 2.4, [2480, 200], {
      conditions: all(
        condition('if-1', "={{ $('Decide status').first().json.status }}", 'notEquals', 'OK'),
        condition('if-2', "={{ $('Settings').first().json.telegramChatId }}", 'notEmpty'),
      ),
      options: {},
    }),
    // The row is already saved here, so a Telegram outage must not turn the upload into an error.
    telegram('Alert on Telegram', [2700, 80], "={{ $('Settings').first().json.telegramChatId }}", `={{ ${escaped("$('Decide status').first().json.message")} }}`, { onError: 'continueRegularOutput' }),
    node('Show result', 'form', 2.5, [2920, 200], {
      operation: 'completion', respondWith: 'text',
      completionTitle: "={{ $('Decide status').first().json.title }}",
      completionMessage: `={{ ${escaped("$('Decide status').first().json.message.split('\\n').slice(1).join('\\n')")}.replace(/\\n/g, '<br>') }}`,
      options: {},
    }, { webhookId: 'c81d5e9a-7b34-4f06-8a2d-3f9e6b1c0d22' }),
  ],
  connections: {},
  settings: { executionOrder: 'v1', timezone: 'Europe/Istanbul', errorWorkflow: ERROR_WORKFLOW_ID },
};
const connect = (workflow, from, ...outputs) => {
  workflow.connections[from] = { main: outputs.map((targets) => [targets].flat().map((name) => ({ node: name, type: 'main', index: 0 }))) };
};
connect(main, 'Upload invoice', 'Settings');
connect(main, 'Settings', 'Prepare file');
connect(main, 'Prepare file', 'Which reader?');
connect(main, 'Which reader?', 'Parse XML', 'Ask Gemini', 'Check invoice');
connect(main, 'Parse XML', 'Map e-Fatura fields');
connect(main, 'Ask Gemini', 'Map AI answer', 'Mark as unreadable');
for (const name of ['Map e-Fatura fields', 'Map AI answer', 'Mark as unreadable']) connect(main, name, 'Check invoice');
connect(main, 'Check invoice', 'Create table if missing');
connect(main, 'Create table if missing', 'Find earlier copy');
connect(main, 'Find earlier copy', 'Decide status');
connect(main, 'Decide status', 'Save invoice');
connect(main, 'Save invoice', 'Needs a person?');
connect(main, 'Needs a person?', 'Alert on Telegram', 'Show result');
connect(main, 'Alert on Telegram', 'Show result');

const errors = {
  id: ERROR_WORKFLOW_ID,
  name: 'Invoice automation errors',
  nodes: [
    note('Note: errors', [-60, -160], 700, 340, 3, '## If the main workflow crashes\nSends the name of the failed step to Telegram. Write your chat ID and choose your bot in **Report error**.'),
    node('When a workflow fails', 'errorTrigger', 1, [0, 40], {}),
    telegram('Report error', [300, 40], 'YOUR_CHAT_ID', `=Otomasyon hata verdi\nAkış: {{ $json.workflow.name }}\nAdım: {{ $json.execution?.lastNodeExecuted ?? '-' }}\nHata: {{ ${escaped("String($json.execution?.error?.message ?? $json.trigger?.error?.message ?? '-')")} }}`),
  ],
  connections: {},
  settings: { executionOrder: 'v1', timezone: 'Europe/Istanbul' },
};
connect(errors, 'When a workflow fails', 'Report error');

for (const [file, workflow] of [['invoice-automation.json', main], ['error-report.json', errors]]) {
  fs.writeFileSync(path.join(root, 'workflows', file), `${JSON.stringify({ ...workflow, active: false, pinData: {} }, null, 2)}\n`);
  console.log(`workflows/${file}: ${workflow.nodes.filter((n) => !n.type.endsWith('stickyNote')).length} nodes`);
}
