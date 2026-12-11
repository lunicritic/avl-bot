const { google } = require('googleapis');
const { readResponse } = require('./ai-inference');
function createSheetsReader(config) {
  if (!config.clientEmail || !config.privateKey) return null;
  const auth = new google.auth.JWT({ email: config.clientEmail, key: config.privateKey.replace(/\\n/g, '\n'), scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly'] });
  const sheets = google.sheets({ version: 'v4', auth });
  const ids = [...new Set([config.season4SpreadsheetId, config.season5SpreadsheetId].filter(Boolean))];
  return async ({ spreadsheet_id, range }) => {
    if (!spreadsheet_id) return { spreadsheets: ids };
    if (!ids.includes(spreadsheet_id)) throw Error('Choose a configured AVL spreadsheet.');
    if (!range) return (await sheets.spreadsheets.get({ spreadsheetId: spreadsheet_id, fields: 'spreadsheetId,spreadsheetUrl,properties.title,sheets.properties' }, { timeout: 30000 })).data;
    if (range.length > 200) throw Error('Invalid A1 range.');
    return (await sheets.spreadsheets.values.get({ spreadsheetId: spreadsheet_id, range, valueRenderOption: 'FORMATTED_VALUE' }, { timeout: 30000 })).data;
  };
}
function createWebSearch({ url, token, fetcher = fetch }) {
  return async (query, signal) => {
    if (!query?.trim() || query.length > 2000) throw Error('Search query must be 1–2,000 characters.');
    const timeout = AbortSignal.timeout(180000), combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    const response = await fetcher(new URL('/integration/league/responses', url), { method: 'POST', redirect: 'error', signal: combined,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'gpt-6.1-sol', effort: 'low', purpose: 'web', input: [{ role: 'user', content: query }] }) });
    const result = await readResponse(response, combined);
    if (!result.output.some(o => o.type === 'web_search_call')) throw Error('The provider returned no web-search evidence.');
    return { text: result.output.flatMap(o => o.content || []).filter(c => c.type === 'output_text').map(c => c.text).join('\n'),
      sources: result.output.flatMap(o => [...(o.action?.sources || []), ...(o.content || []).flatMap(c => c.annotations || [])]) };
  };
}
module.exports = { createSheetsReader, createWebSearch };
