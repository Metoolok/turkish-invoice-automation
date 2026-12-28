// Invoice checks. Plain functions, no n8n code, so they can be tested with "node --test".

const TOLERANCE = 0.05;             // rounding difference allowed, in the invoice currency
const VAT_RATES = [0, 1, 10, 20];   // KDV rates in force; 0 is for exempt sales

// "1.234,56" (Turkish print), "1234.56" (XML) or 1234.56 -> 1234.56
// source matters: "1.250" is 1250 on a printed Turkish invoice but 1.25 in XML.
function toNumber(raw, source) {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw === 'number') return raw;
  let text = String(raw).replace(/[^\d.,-]/g, '');
  if (source !== 'xml') {
    if (text.includes(',')) text = text.replace(/\./g, '').replace(',', '.');
    else if (/^-?\d{1,3}(\.\d{3})+$/.test(text)) text = text.replace(/\./g, '');
  }
  const number = Number(text);
  return text === '' || Number.isNaN(number) ? null : number;
}

// VKN: 10 digits, the last one is a check digit.
function isValidVkn(id) {
  if (!/^\d{10}$/.test(id)) return false;
  const digits = [...id].map(Number);
  let sum = 0;
  for (let i = 0; i < 9; i++) {
    const shifted = (digits[i] + 9 - i) % 10;
    if (shifted === 0) continue;
    const step = (shifted * 2 ** (9 - i)) % 9;
    sum += step === 0 ? 9 : step;
  }
  return (10 - (sum % 10)) % 10 === digits[9];
}

// TCKN: 11 digits, the last two are check digits.
function isValidTckn(id) {
  if (!/^[1-9]\d{10}$/.test(id)) return false;
  const d = [...id].map(Number);
  const odd = d[0] + d[2] + d[4] + d[6] + d[8];
  const even = d[1] + d[3] + d[5] + d[7];
  const tenth = (((odd * 7 - even) % 10) + 10) % 10;
  const eleventh = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  return tenth === d[9] && eleventh === d[10];
}

function isRealDate(text) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text ?? '')) return false;
  const date = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text;
}

const close = (a, b) => Math.abs(a - b) <= TOLERANCE + 1e-9;
const money = (n) => n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Returns clean fields plus a list of problems. An empty list means the invoice passed.
function checkInvoice(raw, today) {
  const source = raw.source ?? 'none';
  const invoice = {
    source,
    supplier: raw.supplier?.trim() || null,
    supplierTaxId: String(raw.supplierTaxId ?? '').replace(/\D/g, '') || null,
    invoiceNumber: String(raw.invoiceNumber ?? '').replace(/\s/g, '').toUpperCase() || null,
    issueDate: raw.issueDate || null,
    currency: String(raw.currency ?? '').trim().toUpperCase().replace(/^(TL|₺)$/, 'TRY') || null,
    netTotal: toNumber(raw.netTotal, source),
    vatTotal: toNumber(raw.vatTotal, source),
    withheldVat: toNumber(raw.withheldVat, source) ?? 0,
    payableTotal: toNumber(raw.payableTotal, source),
  };
  if (raw.problem) return { ...invoice, problems: [raw.problem] };

  const problems = [];
  const labels = {
    supplier: 'satıcı adı', supplierTaxId: 'VKN/TCKN', invoiceNumber: 'fatura numarası', issueDate: 'tarih',
    currency: 'para birimi', netTotal: 'KDV hariç tutar', vatTotal: 'KDV tutarı', payableTotal: 'ödenecek tutar',
  };
  const missing = Object.keys(labels).filter((key) => invoice[key] === null);
  if (missing.length) problems.push(`Eksik alan: ${missing.map((key) => labels[key]).join(', ')}`);

  const { supplierTaxId: id, invoiceNumber: number, issueDate: date, netTotal, vatTotal, withheldVat, payableTotal } = invoice;

  if (id && !isValidVkn(id) && !isValidTckn(id)) problems.push(`VKN/TCKN geçersiz: ${id}`);

  if (date && !isRealDate(date)) problems.push(`Tarih geçersiz: ${date}`);
  else if (date && date > today) problems.push(`Tarih ileride: ${date}`);

  // e-Fatura number: 3 characters + 4 digit year + 9 digit sequence
  const eInvoice = /^[A-Z0-9]{3}(20\d{2})\d{9}$/.exec(number ?? '');
  if (number && source === 'xml' && !eInvoice) problems.push(`e-Fatura numarası biçime uymuyor: ${number}`);
  if (eInvoice && isRealDate(date) && eInvoice[1] !== date.slice(0, 4)) problems.push('Fatura numarasındaki yıl ile tarih uyuşmuyor');

  if (invoice.currency && invoice.currency !== 'TRY') problems.push(`Para birimi TRY değil: ${invoice.currency}`);

  const lines = (raw.vatLines ?? []).map((line) => ({
    rate: toNumber(String(line.rate ?? '').replace('%', ''), source),
    base: toNumber(line.base, source),
    amount: toNumber(line.amount, source),
  }));
  if (!lines.length && !missing.length) problems.push('KDV dökümü okunamadı');
  for (const { rate, base, amount } of lines) {
    if (rate === null || base === null || amount === null) { problems.push('KDV satırı eksik'); continue; }
    if (!VAT_RATES.includes(rate)) problems.push(`Geçerli olmayan KDV oranı: %${rate}`);
    if (!close((base * rate) / 100, amount)) problems.push(`%${rate} KDV ${money((base * rate) / 100)} olmalı, faturada ${money(amount)}`);
  }
  const complete = lines.length && lines.every((line) => line.base !== null && line.amount !== null);
  if (complete && vatTotal !== null) {
    const sum = lines.reduce((total, line) => total + line.amount, 0);
    if (!close(sum, vatTotal)) problems.push(`KDV satırlarının toplamı ${money(sum)}, faturada ${money(vatTotal)}`);
  }
  if (complete && netTotal !== null) {
    const sum = lines.reduce((total, line) => total + line.base, 0);
    if (!close(sum, netTotal)) problems.push(`Matrahların toplamı ${money(sum)}, faturada ${money(netTotal)}`);
  }
  if (netTotal !== null && vatTotal !== null && payableTotal !== null) {
    const expected = netTotal + vatTotal - withheldVat;
    if (!close(expected, payableTotal)) problems.push(`Toplam ${money(expected)} olmalı, faturada ${money(payableTotal)}`);
  }
  if (payableTotal !== null && payableTotal <= 0) problems.push('Ödenecek tutar sıfır ya da eksi');

  return { ...invoice, problems };
}

// EXPORT (left out of the workflow)
module.exports = { toNumber, isValidVkn, isValidTckn, isRealDate, checkInvoice };
