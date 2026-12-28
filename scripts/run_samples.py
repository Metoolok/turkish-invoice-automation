"""Uploads the 18 samples to a running n8n and compares the results with samples/expected.csv.

Usage: python scripts/run_samples.py [http://localhost:5678]
Empty the "invoices" data table first, or old rows will be reported as duplicates.
No extra packages needed.
"""
import csv, html, json, re, sys, time, uuid
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

BASE = (sys.argv[1] if len(sys.argv) > 1 else "http://localhost:5678").rstrip("/")
SAMPLES = Path(__file__).resolve().parent.parent / "samples"
TYPES = {".xml": "text/xml", ".pdf": "application/pdf", ".jpg": "image/jpeg"}
STATUS = {"Fatura kaydedildi": "OK", "Kontrol gerekli": "REVIEW", "Tekrar eden fatura": "DUPLICATE"}


def upload(path):
    """Sends one file through the form and returns the text of the result page."""
    boundary = uuid.uuid4().hex
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="field-0"; filename="{path.name}"\r\n'
            f"Content-Type: {TYPES[path.suffix]}\r\n\r\n").encode() + path.read_bytes() + f"\r\n--{boundary}--\r\n".encode()
    request = Request(f"{BASE}/form/fatura", body, {"Content-Type": f"multipart/form-data; boundary={boundary}"})
    waiting = urlsplit(json.load(urlopen(request, timeout=60))["formWaitingUrl"])
    page, status = f"{BASE}{waiting.path}?{waiting.query}", f"{BASE}{waiting.path}/n8n-execution-status?{waiting.query}"
    for _ in range(300):
        if "form-waiting" in urlopen(status, timeout=30).read().decode():
            text = urlopen(page, timeout=30).read().decode()
            text = re.sub(r"<(script|style).*?</\1>", " ", text, flags=re.S)
            return html.unescape(re.sub(r"<[^>]+>", "\n", text))
        time.sleep(0.5)
    raise TimeoutError(f"no result page for {path.name}")


def field(text, label):
    found = re.search(rf"^\s*{label}: (.*)$", text, re.M)
    return "" if not found or found[1].strip() == "-" else found[1].strip()


def amount(text):
    digits = re.sub(r"[^\d,]", "", text).replace(",", ".")
    return float(digits) if digits else None


correct = wrong_fields = 0
rows = list(csv.DictReader(open(SAMPLES / "expected.csv", encoding="utf-8")))
for row in rows:
    text = upload(SAMPLES / row["fileName"])
    status = next((code for title, code in STATUS.items() if title in text), "?")
    pairs = {
        "supplier": (field(text, "Satıcı"), row["supplier"]),
        "invoiceNumber": (field(text, "Fatura no"), row["invoiceNumber"]),
        "payableTotal": (amount(field(text, "Ödenecek")), float(row["payableTotal"]) if row["payableTotal"] else None),
    }
    differences = [f"{name}: got {got!r}, expected {want!r}" for name, (got, want) in pairs.items() if got != want]
    correct += status == row["status"]
    wrong_fields += len(differences)
    print(f"{'ok  ' if status == row['status'] else 'FAIL'} {row['fileName']:<32} {status:<10} {row['tests']}")
    for line in differences:
        print(f"       {line}")
print(f"\nStatus: {correct}/{len(rows)} correct. Shown fields: {len(rows) * 3 - wrong_fields}/{len(rows) * 3} correct.")
