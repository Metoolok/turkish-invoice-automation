# Turkish invoice automation (n8n)

You upload an invoice. The workflow reads it, checks it, saves it to a table, and sends a Telegram message if a person needs to look at it.

It accepts e-Fatura XML files, PDFs and phone photos.

![Demo: four invoices and their results](docs/demo.gif)

[Demo as a video file](docs/demo.mp4)

## Why the AI does not decide

An AI model can read an invoice, but it can also misread a digit without any warning. So here the AI only copies the fields. Normal code then does the checking:

- Are the check digits of the seller's tax ID (VKN or TCKN) correct?
- Is the KDV (VAT) rate valid, and is the KDV amount right for each rate?
- Does net + KDV − withholding (tevkifat) equal the amount to pay?
- Is the date real, and not in the future?
- Was this invoice saved before, even as a different file type?

If any check fails, the invoice is marked `REVIEW` or `DUPLICATE` and the reason is written next to it. Here the printed total has one wrong digit:

![An invoice with a wrong total, and the message that explains it](docs/result-review.png)

## How it works

![The n8n workflow](docs/workflow.png)

1. **Read.** An e-Fatura XML file is read directly, without AI. PDFs and photos go to Gemini.
2. **Check.** The code in [`src/checks.js`](src/checks.js) runs the checks above.
3. **Save.** Every file gets a row in an n8n data table, including files that could not be read.

The checks do not depend on the model. To use another one, such as Claude, change the request in `src/prepare-file.js`, the **Ask Gemini** step and `src/map-ai.js`.

If Gemini is down or gives a broken answer, the invoice is still saved and marked for review. If Telegram is down, the upload still finishes. If the workflow itself crashes, a second workflow reports the failed step.

## Test results

`samples/` has 18 made-up invoices: clean ones, a blurred photo, several KDV rates, withholding, and nine with a problem on purpose.

| What was tested | Result |
|---|---|
| Final status of the 18 samples, in n8n 2.49.9 | 18 of 18 as expected |
| Saved fields of the 18 samples | all as expected |
| Unit tests for the checks | 7 of 7 pass |
| Tax ID check compared with the `python-stdnum` library, 44,000 numbers | no differences |

**These results do not show how well Gemini reads invoices.** The runs used a [stand-in](tests/fake_gemini.py) that always gives the right answer, so they test the workflow and the checks. The command under [Run the tests](#run-the-tests) measures the real model with your own key.

![The table after all 18 samples](docs/table.png)

## Set it up

You need Docker and a [Gemini API key](https://aistudio.google.com/apikey). Telegram is optional.

```bash
git clone https://github.com/Metoolok/turkish-invoice-automation.git
cd turkish-invoice-automation
docker compose up -d
docker compose exec n8n n8n import:workflow --separate --input=/workflows
```

Then open http://localhost:5678, create the local n8n account, and open **Turkish invoice automation**:

1. In **Ask Gemini**, create a Gemini credential with your API key.
2. For Telegram alerts, write your chat ID in **Settings** and choose your bot in **Alert on Telegram**. Do the same in the **Invoice automation errors** workflow. Without a chat ID, alerts are skipped.
3. Publish the workflow. If you use Telegram, publish the error workflow too.

The upload form is at http://localhost:5678/form/fatura.

I tested the workflow and the import command with the npm version of n8n 2.49.9. I have not run the Docker setup yet.

## Run the tests

```bash
node --test                      # unit tests, no n8n needed
python scripts/run_samples.py    # uploads all 18 samples to your running n8n
```

Empty the `invoices` table before the second command, or old rows will be reported as duplicates.

The code lives in `src/`. After changing it, run `node scripts/build_workflows.js` and import the workflows again.

## Limits

- Do not upload real invoices with a free Gemini key. Google may use that data to improve its products.
- It cannot tell whether an invoice is real or signed. It only checks that the contents are consistent.
- If the same invoice is uploaded twice at the same moment, both copies can be saved as `OK`.
- Invoices in other currencies always go to review. Taxes other than KDV, such as ÖTV, are not supported, so those invoices go to review too.
- The accepted KDV rates (0, 1, 10 and 20%) are written in `src/checks.js` and must be updated if the law changes.
- The upload form has no password. The Docker setup only opens it to your own computer.

## License

MIT
