// n8n node: "Map AI answer"
// Gemini returns its JSON as text. If it is missing or broken, the invoice goes to a person.
const answer = $json.candidates?.[0]?.content?.parts?.filter((part) => !part.thought).map((part) => part.text ?? '').join('');
try {
  const fields = JSON.parse(answer);
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) throw new Error('not an object');
  return [{ json: { ...fields, source: 'ai' } }];
} catch {
  return [{ json: { source: 'ai', problem: 'Yapay zekâ geçerli bir cevap vermedi' } }];
}
