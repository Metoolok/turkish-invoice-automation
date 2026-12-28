"""Creates the 18 made-up test invoices in samples/ and the expected results.

Needs: pip install reportlab pillow pypdfium2
All companies, people and tax numbers here are invented.
"""
import csv, json, random
from datetime import date
from pathlib import Path

import pypdfium2 as pdfium
from PIL import Image, ImageEnhance, ImageFilter
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "samples"
FONTS = Path("/usr/share/fonts/truetype/dejavu")
pdfmetrics.registerFont(TTFont("Body", FONTS / "DejaVuSans.ttf"))
pdfmetrics.registerFont(TTFont("Bold", FONTS / "DejaVuSans-Bold.ttf"))


def vkn(first9):
    """Adds the check digit to a 9 digit prefix."""
    total = 0
    for i, digit in enumerate(map(int, first9)):
        shifted = (digit + 9 - i) % 10
        if shifted:
            total += (shifted * 2 ** (9 - i)) % 9 or 9
    return first9 + str((10 - total % 10) % 10)


BUYER = ("Deneme Alıcı Ltd. Şti.", vkn("999999900"))
SELLERS = {
    "kirtasiye": ("Örnek Kırtasiye A.Ş.", vkn("999999901")),
    "yazilim": ("Hayali Yazılım Ltd. Şti.", vkn("999999902")),
    "gida": ("Kurgu Gıda Pazarlama A.Ş.", vkn("999999903")),
    "temizlik": ("Farazi Temizlik Hizmetleri Ltd. Şti.", vkn("999999904")),
    "makine": ("Numune Makine Sanayi A.Ş.", vkn("999999905")),
}


def tr(number):
    return f"{number:,.2f}".replace(",", "_").replace(".", ",").replace("_", ".")


def invoice(seller, number, day, lines, withheld=0.0, **printed):
    """lines: (description, quantity, unit price, KDV rate). printed: values to print wrongly on purpose."""
    name, tax_id = SELLERS[seller]
    bases = {}
    for _, quantity, price, rate in lines:
        bases[rate] = round(bases.get(rate, 0) + quantity * price, 2)
    vat = {rate: round(base * rate / 100, 2) for rate, base in bases.items()}
    vat.update(printed.pop("vat", {}))
    net, vat_total = round(sum(bases.values()), 2), round(sum(vat.values()), 2)
    withheld_vat = round(vat_total * withheld, 2)
    data = dict(supplier=name, tax_id=tax_id, number=number, date=day, lines=lines, bases=bases, vat=vat, net=net,
                vat_total=vat_total, withheld=withheld_vat, payable=round(net + vat_total - withheld_vat, 2))
    data.update(printed)
    return data


def draw_pdf(path, d):
    c = canvas.Canvas(str(path), pagesize=A4, invariant=1)
    c.setTitle("Örnek fatura")
    def put(x, y, text, font="Body", size=9, right=False):
        c.setFont(font, size)
        (c.drawRightString if right else c.drawString)(x, y, text)
    c.saveState(); c.setFillGray(0.9); c.translate(300, 400); c.rotate(45)
    c.setFont("Bold", 46); c.drawCentredString(0, 0, "ÖRNEK - GEÇERSİZ"); c.restoreState()
    put(50, 780, d["supplier"], "Bold", 13)
    put(50, 763, f"VKN: {d['tax_id']}")
    put(50, 749, "Örnek Mah. Deneme Sok. No: 1 Adana")
    put(545, 780, "FATURA", "Bold", 16, True)
    if d["number"]:
        put(545, 763, f"Fatura No: {d['number']}", right=True)
    y, m, day = d["date"].split("-")
    put(545, 749, f"Fatura Tarihi: {day}.{m}.{y}", right=True)
    put(50, 715, "Sayın", "Bold"); put(50, 701, BUYER[0]); put(50, 687, f"VKN: {BUYER[1]}")
    top = 650
    for x, label, right in ((50, "Açıklama", 0), (320, "Miktar", 1), (400, "Birim Fiyat", 1), (455, "KDV", 1), (545, "Tutar", 1)):
        put(x, top, label, "Bold", 9, right)
    c.line(50, top - 5, 545, top - 5)
    row = top - 20
    for text, quantity, price, rate in d["lines"]:
        put(50, row, text); put(320, row, str(quantity), right=True); put(400, row, tr(price), right=True)
        put(455, row, f"%{rate}", right=True); put(545, row, tr(quantity * price), right=True)
        row -= 16
    c.line(50, row + 6, 545, row + 6); row -= 14
    totals = [("Mal Hizmet Toplam Tutarı", d["net"])]
    for rate, base in d["bases"].items():
        totals += [(f"KDV Matrahı (%{rate})", base), (f"Hesaplanan KDV (%{rate})", d["vat"][rate])]
    if d["withheld"]:
        totals.append(("KDV Tevkifatı", d["withheld"]))
    for label, amount in totals:
        put(440, row, label, right=True); put(545, row, tr(amount) + " TL", right=True); row -= 15
    put(440, row, "Ödenecek Tutar", "Bold", 10, True); put(545, row, tr(d["payable"]) + " TL", "Bold", 10, True)
    c.save()


def draw_note(path):
    c = canvas.Canvas(str(path), pagesize=A4, invariant=1)
    c.setFont("Bold", 14); c.drawString(50, 780, "Toplantı Notu")
    c.setFont("Body", 10)
    for i, text in enumerate(["Katılanlar: satış ve depo ekibi", "Yeni raf düzeni ocak ayında denenecek.", "Bir sonraki toplantı: pazartesi 10.00"]):
        c.drawString(50, 750 - i * 18, text)
    c.save()


def draw_photo(path, d, angle, blur, contrast, scale):
    """Renders the invoice, then makes it look like a phone photo."""
    temp = path.with_suffix(".pdf")
    draw_pdf(temp, d)
    page = pdfium.PdfDocument(str(temp))[0].render(scale=scale).to_pil().convert("RGB")
    temp.unlink()
    page = page.rotate(angle, expand=True, fillcolor=(120, 104, 88), resample=Image.BICUBIC)
    page = ImageEnhance.Contrast(page.filter(ImageFilter.GaussianBlur(blur))).enhance(contrast)
    noise = Image.effect_noise(page.size, 22).convert("RGB")
    Image.blend(page, noise, 0.10).save(path, quality=82)


def write_xml(path, d):
    subtotals = "".join(f"""
    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="TRY">{base:.2f}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="TRY">{d['vat'][rate]:.2f}</cbc:TaxAmount>
      <cbc:Percent>{rate}</cbc:Percent>
      <cac:TaxCategory><cac:TaxScheme><cbc:Name>KDV</cbc:Name><cbc:TaxTypeCode>0015</cbc:TaxTypeCode></cac:TaxScheme></cac:TaxCategory>
    </cac:TaxSubtotal>""" for rate, base in d["bases"].items())
    withheld = f"""
  <cac:WithholdingTaxTotal><cbc:TaxAmount currencyID="TRY">{d['withheld']:.2f}</cbc:TaxAmount></cac:WithholdingTaxTotal>""" if d["withheld"] else ""
    def party(tag, name, tax_id):
        return f"""
  <cac:{tag}><cac:Party>
    <cac:PartyIdentification><cbc:ID schemeID="VKN">{tax_id}</cbc:ID></cac:PartyIdentification>
    <cac:PartyName><cbc:Name>{name}</cbc:Name></cac:PartyName>
  </cac:Party></cac:{tag}>"""
    path.write_text(f"""<?xml version="1.0" encoding="UTF-8"?>
<!-- ÖRNEK - GEÇERSİZ: test için uydurulmuş, imzasız, kısaltılmış bir UBL-TR faturası -->
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:UBLVersionID>2.1</cbc:UBLVersionID>
  <cbc:ID>{d['number']}</cbc:ID>
  <cbc:IssueDate>{d['date']}</cbc:IssueDate>
  <cbc:DocumentCurrencyCode>TRY</cbc:DocumentCurrencyCode>{party("AccountingSupplierParty", d['supplier'], d['tax_id'])}{party("AccountingCustomerParty", *BUYER)}
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="TRY">{d['vat_total']:.2f}</cbc:TaxAmount>{subtotals}
  </cac:TaxTotal>{withheld}
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="TRY">{d['net']:.2f}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="TRY">{d['net']:.2f}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="TRY">{d['net'] + d['vat_total']:.2f}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="TRY">{d['payable']:.2f}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
</Invoice>
""", encoding="utf-8")


first = invoice("kirtasiye", "ORN2026000000101", "2026-12-02", [("A4 kağıt (koli)", 5, 780.00, 20), ("Toner", 2, 1450.50, 20)])
good_photo = dict(angle=2.2, blur=0.6, contrast=0.95, scale=2.0)
bad_photo = dict(angle=-5.0, blur=1.6, contrast=0.55, scale=1.5)
# (file name, invoice, expected status, what the case tests, photo settings)
CASES = [
    ("01-temiz.pdf", first, "OK", "clean PDF, one KDV rate"),
    ("02-uc-kdv-orani.pdf", invoice("gida", "ORN2026000000102", "2026-12-03", [("Un (kg)", 100, 18.75, 1), ("Yemek hizmeti", 12, 240.00, 10), ("Plastik kasa", 8, 135.90, 20)]), "OK", "three KDV rates on one invoice"),
    ("03-tevkifat.pdf", invoice("temizlik", "ORN2026000000103", "2026-12-04", [("Aylık temizlik hizmeti", 1, 42000.00, 20)], withheld=0.9), "OK", "KDV withholding (9/10)"),
    ("04-buyuk-tutar.pdf", invoice("makine", "ORN2026000000104", "2026-12-07", [("CNC tezgahı", 1, 1284650.75, 20)]), "OK", "large amount with thousand separators"),
    ("05-foto.jpg", invoice("yazilim", "ORN2026000000105", "2026-12-08", [("Yazılım bakım desteği", 3, 6500.00, 20)]), "OK", "phone photo", good_photo),
    ("06-bulanik-foto.jpg", invoice("kirtasiye", "ORN2026000000106", "2026-12-09", [("Klasör", 40, 62.35, 20), ("Kitap", 6, 215.00, 0)]), "OK", "blurred, tilted, low contrast photo", bad_photo),
    ("07-efatura.xml", invoice("yazilim", "ORN2026000000107", "2026-12-10", [("Lisans", 10, 899.90, 20)]), "OK", "e-Fatura XML"),
    ("08-efatura-uc-oran.xml", invoice("gida", "ORN2026000000108", "2026-12-11", [("Bulgur (kg)", 250, 32.40, 1), ("Bal", 20, 410.00, 10), ("Koli bandı", 30, 44.99, 20)]), "OK", "e-Fatura XML, three KDV rates"),
    ("09-efatura-tevkifat.xml", invoice("temizlik", "ORN2026000000109", "2026-12-14", [("Cam temizliği", 1, 15750.00, 20)], withheld=0.9), "OK", "e-Fatura XML with withholding"),
    ("10-yanlis-toplam.pdf", invoice("makine", "ORN2026000000110", "2026-12-15", [("Rulman", 24, 318.00, 20)], payable=9858.40), "REVIEW", "one wrong digit in the total"),
    ("11-yanlis-kdv.pdf", invoice("yazilim", "ORN2026000000111", "2026-12-15", [("Danışmanlık (saat)", 16, 1250.00, 20)], vat={20: 3000.00}), "REVIEW", "KDV does not match its base"),
    ("12-hatali-vkn.pdf", invoice("gida", "ORN2026000000112", "2026-12-16", [("Zeytinyağı", 15, 640.00, 1)], tax_id=vkn("999999903")[:-1] + str((int(vkn("999999903")[-1]) + 1) % 10)), "REVIEW", "VKN check digit is wrong"),
    ("13-eski-kdv-orani.pdf", invoice("kirtasiye", "ORN2026000000113", "2026-12-17", [("Yazıcı", 1, 7200.00, 18)]), "REVIEW", "old 18% KDV rate"),
    ("14-numarasiz.pdf", invoice("temizlik", None, "2026-12-18", [("Halı yıkama", 6, 450.00, 20)]), "REVIEW", "no invoice number"),
    ("15-tekrar-foto.jpg", first, "DUPLICATE", "photo of invoice 01", good_photo),
    ("16-efatura-ileri-tarih.xml", invoice("makine", "ORN2099000000116", "2099-01-05", [("Yedek parça", 2, 990.00, 20)]), "REVIEW", "date in the future"),
    ("17-efatura-yanlis-toplam.xml", invoice("yazilim", "ORN2026000000117", "2026-12-21", [("Sunucu kirası", 1, 5400.00, 20)], payable=6840.00), "REVIEW", "XML total is wrong"),
    ("18-fatura-degil.pdf", None, "REVIEW", "not an invoice"),
]


def main():
    OUT.mkdir(exist_ok=True)
    random.seed(7)
    rows, answers = [], {}
    for name, d, status, tests, *photo in CASES:
        path = OUT / name
        if d is None:
            draw_note(path)
        elif path.suffix == ".pdf":
            draw_pdf(path, d)
        elif path.suffix == ".xml":
            write_xml(path, d)
        else:
            draw_photo(path, d, **photo[0])
        g = lambda key: "" if d is None or d[key] is None else d[key]
        rows.append(dict(fileName=name, status=status, supplier=g("supplier"), supplierTaxId=g("tax_id"), invoiceNumber=g("number"),
                         issueDate=g("date"), netTotal=g("net"), vatTotal=g("vat_total"), withheldVat=g("withheld"), payableTotal=g("payable"), tests=tests))
        if path.suffix != ".xml":
            answers[name] = dict.fromkeys(("supplier", "supplierTaxId", "invoiceNumber", "issueDate", "currency", "netTotal", "vatTotal", "withheldVat", "payableTotal")) | {"vatLines": []} if d is None else dict(
                supplier=d["supplier"], supplierTaxId=d["tax_id"], invoiceNumber=d["number"], issueDate=d["date"], currency="TL", netTotal=tr(d["net"]),
                vatLines=[dict(rate=f"%{r}", base=tr(b), amount=tr(d["vat"][r])) for r, b in d["bases"].items()],
                vatTotal=tr(d["vat_total"]), withheldVat=tr(d["withheld"]) if d["withheld"] else None, payableTotal=tr(d["payable"]))
    with open(OUT / "expected.csv", "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, rows[0].keys(), lineterminator="\n")
        writer.writeheader(); writer.writerows(rows)
    (ROOT / "tests" / "perfect-answers.json").write_text(json.dumps(answers, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(CASES)} files written to {OUT}")


if __name__ == "__main__":
    main()
