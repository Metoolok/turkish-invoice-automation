// n8n node: "Decide status"
// OK: saved, nobody has to look. REVIEW: a check failed. DUPLICATE: this invoice was saved before.
const invoice = $('Check invoice').first().json;
const earlier = invoice.invoiceKey ? $input.all().map((item) => item.json).filter((row) => row.invoiceKey === invoice.invoiceKey) : [];

const problems = [...invoice.problems];
if (earlier.length) problems.unshift(`Bu fatura daha önce yüklenmiş: ${earlier[0].fileName}`);
const status = earlier.length ? 'DUPLICATE' : problems.length ? 'REVIEW' : 'OK';

const title = { OK: 'Fatura kaydedildi', REVIEW: 'Kontrol gerekli', DUPLICATE: 'Tekrar eden fatura' }[status];
const total = invoice.payableTotal === null ? '-' : `${invoice.payableTotal.toLocaleString('tr-TR', { minimumFractionDigits: 2 })} ${invoice.currency ?? ''}`;
const message = [
  title,
  `Dosya: ${invoice.fileName}`,
  `Satıcı: ${invoice.supplier ?? '-'}`,
  `Fatura no: ${invoice.invoiceNumber ?? '-'}`,
  `Ödenecek: ${total}`,
  ...problems.map((problem) => `• ${problem}`),
].join('\n');

const { problems: _list, ...fields } = invoice;
return [{ json: { ...fields, status, problems: problems.join(' | '), title, message } }];
