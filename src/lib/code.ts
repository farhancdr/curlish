// Writes a request as code. Pure, tested.
import { headersToCopy, toCurl } from './curl.ts';
import { type ApiRequest, buildUrl, formatJson, type Header, isJson, textBody, withScheme } from './request.ts';
import { FORBIDDEN } from './send.ts';

// These languages keep headers in a map, so repeated ones are joined, which means the same in HTTP.
function headerMap(req: ApiRequest): Header[] {
  const map = new Map<string, Header>();
  for (const [name, value] of headersToCopy(req)) {
    const known = map.get(name.toLowerCase());
    if (known) known[1] += `, ${value}`;
    else map.set(name.toLowerCase(), [name, value]);
  }
  return [...map.values()];
}

const formFields = (req: ApiRequest) => (
  req.body.mode === 'multipart' ? req.body.fields.filter((f) => f.enabled && f.key) : null);
const indent = (text: string, by: string) => text.replace(/\n/g, `\n${by}`);

// ---- JavaScript ----

// Readable JSON when it stands for exactly the same data. Large numbers, for example, would be rounded.
function jsBody(text: string): string {
  if (/^\s*[[{]/.test(text) && isJson(text) && !text.includes('__proto__')) {
    const pretty = formatJson(text);
    if (pretty === formatJson(JSON.stringify(JSON.parse(text)))) return `JSON.stringify(${indent(pretty, '  ')})`;
  }
  return JSON.stringify(text);
}

export function toFetch(req: ApiRequest): string {
  const str = JSON.stringify;
  const headers = headerMap(req);
  const fields = formFields(req);
  const text = textBody(req);
  const lines: string[] = [];

  const ignored = headers.map(([n]) => n).filter((n) => FORBIDDEN.test(n));
  if (ignored.length) lines.push(`// Web pages can't set these headers, but Node.js can: ${ignored.join(', ')}`);
  if (fields) {
    lines.push('const form = new FormData();');
    for (const f of fields) {
      lines.push(f.type === 'file'
        ? `form.append(${str(f.key)}, file); // the File to upload${f.fileName ? `: ${str(f.fileName)}` : ''}`
        : `form.append(${str(f.key)}, ${str(f.value)});`);
    }
    lines.push('');
  }
  lines.push(`const response = await fetch(${str(withScheme(buildUrl(req)))}, {`, `  method: ${str(req.method)},`);
  if (headers.length) lines.push('  headers: {', ...headers.map(([n, v]) => `    ${str(n)}: ${str(v)},`), '  },');
  if (fields) lines.push('  body: form,');
  else if (text) lines.push(`  body: ${jsBody(text)},`);
  lines.push('});', 'console.log(response.status, await response.text());');
  return lines.join('\n');
}

// ---- Python ----

function pyString(text: string): string {
  const escaped = text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r/g, '\\r').replace(/\t/g, '\\t')
    .replace(/[\0-\x09\x0b-\x1f]/g, (c) => `\\x${c.charCodeAt(0).toString(16).padStart(2, '0')}`);
  if (!text.includes('\n')) return `"${escaped}"`;
  return `"""${escaped.replace(/\\"(?!$|\\")/g, '"')}"""`; // a lone quote is safe between triple quotes
}

export function toPython(req: ApiRequest): string {
  const headers = headerMap(req);
  const fields = formFields(req);
  const text = textBody(req);
  const lines = ['import requests', '', 'response = requests.request(',
    `    ${pyString(req.method)},`, `    ${pyString(withScheme(buildUrl(req)))},`];
  if (headers.length) lines.push('    headers={', ...headers.map(([n, v]) => `        ${pyString(n)}: ${pyString(v)},`), '    },');
  if (fields) {
    lines.push('    files=[', ...fields.map((f) => {
      const name = pyString(f.fileName || 'file');
      return `        (${pyString(f.key)}, ${f.type === 'file' ? `(${name}, open(${name}, "rb"))` : `(None, ${pyString(f.value)})`}),`;
    }), '    ],');
  } else if (text) lines.push(`    data=${pyString(text)}.encode(),`);
  lines.push(')', 'print(response.status_code, response.text)');
  return lines.join('\n');
}

// ---- PowerShell ----

// PowerShell also treats curly quotes as quotes.
const psString = (text: string) => `'${text.replace(/['‘’‚‛]/g, '$&$&')}'`;
const PS_METHODS = /^(GET|HEAD|POST|PUT|DELETE|TRACE|OPTIONS|MERGE|PATCH)$/;

export function toPowerShell(req: ApiRequest): string {
  const url = withScheme(buildUrl(req));
  const fields = formFields(req);
  const text = textBody(req);
  const lines: string[] = [];
  const options = [`-Uri ${psString(url)}`, `${PS_METHODS.test(req.method) ? '-Method' : '-CustomMethod'} ${psString(req.method)}`];

  // Windows PowerShell ignores a Cookie header, and wants these two as options.
  const own = /^(cookie|user-agent|content-type)$/i;
  const headers = headerMap(req);
  const cookies = req.cookies.filter((c) => c.enabled && c.key);
  if (cookies.length) {
    const host = psString(new URL(url).hostname);
    lines.push('$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession',
      ...cookies.map((c) => `$session.Cookies.Add((New-Object System.Net.Cookie(${psString(c.key)}, ${psString(c.value)}, '/', ${host})))`));
    options.push('-WebSession $session');
  }
  const plain = headers.filter(([n]) => !own.test(n));
  if (plain.length) {
    lines.push('$headers = @{', ...plain.map(([n, v]) => `  ${psString(n)} = ${psString(v)}`), '}');
    options.push('-Headers $headers');
  }
  for (const [name, value] of headers) {
    if (/^user-agent$/i.test(name)) options.push(`-UserAgent ${psString(value)}`);
    if (/^content-type$/i.test(name)) options.push(`-ContentType ${psString(value)}`);
  }
  if (fields) {
    const form = new Map<string, string[]>();
    for (const f of fields) {
      const value = f.type === 'file' ? `(Get-Item ${psString(f.fileName || 'file')})` : psString(f.value);
      form.set(f.key, [...(form.get(f.key) ?? []), value]);
    }
    lines.unshift('# Forms need PowerShell 7');
    lines.push('$form = @{', ...[...form].map(([key, values]) => (
      `  ${psString(key)} = ${values.length > 1 ? `@(${values.join(', ')})` : values[0]}`)), '}');
    options.push('-Form $form');
  } else if (text) {
    lines.push(`$body = [System.Text.Encoding]::UTF8.GetBytes(${psString(text)})`);
    options.push('-Body $body');
  }
  lines.push(`$response = Invoke-WebRequest -UseBasicParsing ${options.join(' `\n  ')}`, '$response.Content');
  return lines.join('\n');
}

export const CODE_FORMATS: { label: string; write: (req: ApiRequest) => string }[] = [
  { label: 'cURL', write: toCurl },
  { label: 'JavaScript (fetch)', write: toFetch },
  { label: 'Python (requests)', write: toPython },
  { label: 'PowerShell', write: toPowerShell },
];
