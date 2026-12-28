// n8n node: "Check invoice"
// The functions above come from src/checks.js.
const today = $now.setZone('Europe/Istanbul').toFormat('yyyy-MM-dd');
const result = checkInvoice($json, today);
const fileName = $('Prepare file').first().json.fileName;
// Same seller + same number = same invoice.
const invoiceKey = result.supplierTaxId && result.invoiceNumber ? `${result.supplierTaxId}-${result.invoiceNumber}` : '';
return [{ json: { ...result, fileName, invoiceKey } }];
