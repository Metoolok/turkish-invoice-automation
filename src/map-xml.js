// n8n node: "Map e-Fatura fields"
// Turns a UBL-TR e-Fatura (already parsed by the XML node) into the same shape the AI returns.
const list = (value) => (value === undefined || value === null ? [] : Array.isArray(value) ? value : [value]);
const value = (node) => (node === undefined || node === null ? null : String(typeof node === 'object' ? node._ ?? '' : node).trim() || null);

if (!Object.keys($json).length || $json.error) return [{ json: { source: 'xml', problem: 'XML dosyası bozuk' } }];
const invoice = $json.Invoice ?? $json['inv:Invoice'];
if (!invoice) return [{ json: { source: 'xml', problem: 'XML bir e-Fatura değil' } }];

const party = invoice['cac:AccountingSupplierParty']?.['cac:Party'] ?? {};
const taxId = list(party['cac:PartyIdentification'])
  .map((entry) => entry['cbc:ID'])
  .find((id) => ['VKN', 'TCKN'].includes(id?.schemeID));
const person = party['cac:Person'];
const totals = invoice['cac:LegalMonetaryTotal'] ?? {};

const KDV = '0015'; // GİB tax code for KDV (VAT)
const vatLines = list(invoice['cac:TaxTotal'])
  .flatMap((total) => list(total['cac:TaxSubtotal']))
  .filter((sub) => value(sub['cac:TaxCategory']?.['cac:TaxScheme']?.['cbc:TaxTypeCode']) === KDV)
  .map((sub) => ({ rate: value(sub['cbc:Percent']), base: value(sub['cbc:TaxableAmount']), amount: value(sub['cbc:TaxAmount']) }));
const withheld = list(invoice['cac:WithholdingTaxTotal']).map((total) => Number(value(total['cbc:TaxAmount'])));

return [{ json: {
  source: 'xml',
  supplier: value(party['cac:PartyName']?.['cbc:Name'])
    ?? ([value(person?.['cbc:FirstName']), value(person?.['cbc:FamilyName'])].filter(Boolean).join(' ') || null),
  supplierTaxId: value(taxId),
  invoiceNumber: value(invoice['cbc:ID']),
  issueDate: value(invoice['cbc:IssueDate']),
  currency: value(invoice['cbc:DocumentCurrencyCode']),
  netTotal: value(totals['cbc:TaxExclusiveAmount']),
  vatLines,
  vatTotal: vatLines.length ? vatLines.reduce((sum, line) => sum + Number(line.amount), 0).toFixed(2) : null,
  withheldVat: withheld.length ? withheld.reduce((a, b) => a + b, 0).toFixed(2) : null,
  payableTotal: value(totals['cbc:PayableAmount']),
} }];
