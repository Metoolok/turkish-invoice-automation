const test = require('node:test');
const assert = require('node:assert/strict');
const { toNumber, isValidVkn, isValidTckn, isRealDate, checkInvoice } = require('../src/checks.js');

const TODAY = '2026-12-27';
const good = {
  source: 'ai', supplier: 'Örnek A.Ş.', supplierTaxId: '1234567890', invoiceNumber: 'ABC2026000000001',
  issueDate: '2026-12-01', currency: 'TL', netTotal: '1.000,00',
  vatLines: [{ rate: '%20', base: '1.000,00', amount: '200,00' }],
  vatTotal: '200,00', withheldVat: null, payableTotal: '1.200,00',
};
const problemsOf = (change) => checkInvoice({ ...good, ...change }, TODAY).problems;

test('reads Turkish and XML numbers', () => {
  assert.equal(toNumber('1.234,56', 'ai'), 1234.56);
  assert.equal(toNumber('12.345.678,90 TL', 'ai'), 12345678.9);
  assert.equal(toNumber('1.250', 'ai'), 1250);
  assert.equal(toNumber('1.250', 'xml'), 1.25);
  assert.equal(toNumber('850,5', 'ai'), 850.5);
  assert.equal(toNumber('1234.56', 'ai'), 1234.56);
  assert.equal(toNumber('yok', 'ai'), null);
  assert.equal(toNumber(null, 'ai'), null);
});

test('checks VKN and TCKN digits', () => {
  assert.ok(isValidVkn('1234567890'));
  assert.ok(!isValidVkn('1234567891'));
  assert.ok(!isValidVkn('123456789'));
  assert.ok(isValidTckn('10000000146'));
  assert.ok(!isValidTckn('10000000147'));
});

test('checks dates', () => {
  assert.ok(isRealDate('2028-02-29'));
  assert.ok(!isRealDate('2026-02-29'));
  assert.ok(!isRealDate('01.12.2026'));
});

test('accepts a correct invoice', () => {
  const result = checkInvoice(good, TODAY);
  assert.deepEqual(result.problems, []);
  assert.equal(result.currency, 'TRY');
  assert.equal(result.payableTotal, 1200);
});

test('accepts KDV withholding (tevkifat)', () => {
  assert.deepEqual(problemsOf({ withheldVat: '100,00', payableTotal: '1.100,00' }), []);
});

test('allows a rounding difference of 0.05 but not more', () => {
  assert.deepEqual(problemsOf({ payableTotal: '1.200,05' }), []);
  assert.equal(problemsOf({ payableTotal: '1.200,06' }).length, 1);
});

test('finds each kind of problem', () => {
  assert.match(problemsOf({ payableTotal: '1.300,00' })[0], /Toplam 1\.200,00 olmalı/);
  assert.match(problemsOf({ supplierTaxId: '1234567891' })[0], /VKN\/TCKN geçersiz/);
  assert.match(problemsOf({ issueDate: '2027-01-01', invoiceNumber: 'A-1' })[0], /Tarih ileride/);
  assert.match(problemsOf({ issueDate: '2025-12-01' })[0], /yıl ile tarih uyuşmuyor/);
  assert.match(problemsOf({ invoiceNumber: null })[0], /Eksik alan: fatura numarası/);
  assert.match(problemsOf({ currency: 'EUR' })[0], /TRY değil/);
  assert.match(problemsOf({ vatLines: [] })[0], /KDV dökümü/);
  assert.match(problemsOf({ vatLines: [{ rate: '18', base: '1.000,00', amount: '180,00' }], vatTotal: '180,00', payableTotal: '1.180,00' })[0], /KDV oranı: %18/);
  assert.match(problemsOf({ problem: 'Okunamadı' })[0], /Okunamadı/);
});
