"""A stand-in for Gemini, to test the workflow without an API key.

It knows the 18 samples and always returns the perfect answer, so it says nothing about how well the real model reads.
Start it, then in the "Ask Gemini" node replace https://generativelanguage.googleapis.com with http://127.0.0.1:9911
(http://host.docker.internal:9911 when n8n runs in Docker Desktop).
"""
import base64, hashlib, json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ANSWERS = json.loads((ROOT / "tests" / "perfect-answers.json").read_text(encoding="utf-8"))
KNOWN = {hashlib.sha256((ROOT / "samples" / name).read_bytes()).hexdigest(): answer for name, answer in ANSWERS.items()}


class Handler(BaseHTTPRequestHandler):
    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        data = base64.b64decode(request["contents"][0]["parts"][0]["inlineData"]["data"])
        answer = KNOWN.get(hashlib.sha256(data).hexdigest())
        body = json.dumps({"candidates": [{"content": {"parts": [{"text": json.dumps(answer)}]}}]} if answer else {"error": "unknown file"}).encode()
        self.send_response(200 if answer else 503)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


ThreadingHTTPServer(("127.0.0.1", 9911), Handler).serve_forever()
