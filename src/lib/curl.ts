// Turns a cURL command into a request, and a request back into a cURL command.
import type { ApiRequest, Header, Row } from './request.ts';
import { buildUrl, createRequest, effectiveHeaders, isJson, textBody, withScheme } from './request.ts';

// ---- splitting a command into arguments ----

const ANSI: Record<string, string> = { n: '\n', t: '\t', r: '\r', a: '\x07', b: '\b', e: '\x1b', E: '\x1b', f: '\f', v: '\v' };

// Reads the inside of $'...' starting at i. Returns [text, index after the closing quote].
function readAnsi(src: string, i: number): [text: string, end: number] {
  let out = '';
  let bytes: number[] = []; // \xHH and \ooo are bytes, so a run of them may form one UTF-8 character
  const flush = () => {
    if (bytes.length) out += new TextDecoder().decode(Uint8Array.from(bytes));
    bytes = [];
  };
  while (i < src.length) {
    if (src[i] === "'") { flush(); return [out, i + 1]; }
    if (src[i] !== '\\') { flush(); out += src[i++]; continue; }
    const rest = src.slice(i + 1, i + 10);
    let m: string[] | null;
    if ((m = /^x([\da-f]{1,2})/i.exec(rest))) bytes.push(parseInt(m[1], 16));
    else if ((m = /^([0-7]{1,3})/.exec(rest))) bytes.push(parseInt(m[1], 8) & 255);
    else {
      flush();
      if ((m = /^u([\da-f]{1,4})/i.exec(rest))) out += String.fromCharCode(parseInt(m[1], 16));
      else if ((m = /^U([\da-f]{1,8})/.exec(rest))) out += String.fromCodePoint(parseInt(m[1], 16));
      else { m = [rest[0] ?? '']; out += ANSI[m[0]] ?? m[0]; }
    }
    i += 1 + m[0].length;
  }
  throw new Error('A quote is never closed. Was the whole command copied?');
}

function splitBash(src: string): string[] {
  const args: string[] = [];
  let cur: string | null = null; // null means "between arguments", so '' can be a real empty argument
  let i = 0;
  const push = () => { if (cur !== null) args.push(cur); cur = null; };
  while (i < src.length) {
    const c = src[i];
    const next = src[i + 1] ?? '';
    if (/\s/.test(c)) { push(); i++; continue; }
    if ((c === '\\' || c === '`') && /^\r?\n/.test(src.slice(i + 1, i + 3))) {
      i += next === '\r' ? 3 : 2; // line continuation (bash or PowerShell)
      continue;
    }
    // The end of the curl command: a pipe, redirect or another command.
    // A bare & inside a URL is kept, since people often forget to quote it.
    if (c === '|' || (/[;&]/.test(c) && /^[\s&]?$/.test(next))) break;
    if (/[<>]/.test(c) && (cur === null || /^[12]$/.test(cur))) { cur = null; break; }
    if (c === '#' && cur === null) {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    cur ??= '';
    if (c === "'") {
      const end = src.indexOf("'", i + 1);
      if (end < 0) throw new Error('A quote is never closed. Was the whole command copied?');
      cur += src.slice(i + 1, end);
      i = end + 1;
    } else if (c === '$' && next === "'") {
      const [text, end] = readAnsi(src, i + 2);
      cur += text;
      i = end;
    } else if (c === '"') {
      i++;
      while (src[i] !== '"') {
        if (i >= src.length) throw new Error('A quote is never closed. Was the whole command copied?');
        if (src[i] === '\\' && /["\\$`\n]/.test(src[i + 1] ?? '')) {
          if (src[i + 1] !== '\n') cur += src[i + 1];
          i += 2;
        } else cur += src[i++];
      }
      i++;
    } else if (c === '\\') {
      cur += next;
      i += 2;
    } else {
      cur += c;
      i++;
    }
  }
  push();
  return args;
}

// Chrome's "Copy as cURL (cmd)": ^ escapes the next character, ^ + blank line is a newline.
const isCmd = (src: string) => /^[^'"]*\^"/.test(src) || (/\^\r?\n/.test(src) && !/\\\r?\n/.test(src) && !/'/.test(src.split('"')[0]));

function splitCmd(src: string): string[] {
  const text = src
    .replace(/\^\r?\n(\r?\n)?|\^([\s\S])/g, (_, blank?: string, char?: string) => char ?? (blank ? '\n' : ' '));
  const args: string[] = [];
  let cur: string | null = null;
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\' && /["\\]/.test(text[i + 1] ?? '')) cur = (cur ?? '') + text[++i];
    else if (c === '"') { quoted = !quoted; cur ??= ''; }
    else if (!quoted && /\s/.test(c)) { if (cur !== null) args.push(cur); cur = null; }
    else cur = (cur ?? '') + c;
  }
  if (quoted) throw new Error('A quote is never closed. Was the whole command copied?');
  if (cur !== null) args.push(cur);
  return args;
}

export function splitCommand(src: string): string[] {
  return isCmd(src) ? splitCmd(src) : splitBash(src);
}

// ---- options ----

const SHORT: Record<string, string> = {
  X: 'request', H: 'header', d: 'data', F: 'form', b: 'cookie', u: 'user', A: 'user-agent',
  e: 'referer', G: 'get', I: 'head', T: 'upload-file', x: 'proxy', k: 'insecure', E: 'cert', K: 'config', ':': 'next',
};
const SHORT_WITH_VALUE = new Set('XHdFbuAeTxEKocmwrCDYyzQtPU');
const LONG_WITH_VALUE = new Set(`request header data data-raw data-binary data-ascii data-urlencode json form
  form-string cookie user user-agent referer upload-file proxy cert config url oauth2-bearer aws-sigv4 url-query
  output cookie-jar max-time connect-timeout write-out range continue-at dump-header speed-limit speed-time
  time-cond quote proxy-user cacert capath cert-type key key-type pass ciphers tls13-ciphers curves tls-max
  resolve connect-to interface local-port dns-servers doh-url limit-rate max-filesize max-redirs retry
  retry-delay retry-max-time retry-connrefused-time noproxy preproxy socks4 socks4a socks5 socks5-hostname
  proxy-header unix-socket abstract-unix-socket trace trace-ascii stderr keepalive-time proto proto-default
  proto-redir pinnedpubkey crlfile engine expect100-timeout happy-eyeballs-timeout-ms netrc-file output-dir
  service-name delegation request-target variable rate parallel-max create-file-mode etag-save etag-compare
  hsts alt-svc`.split(/\s+/));

const UNSUPPORTED: Record<string, string> = {
  proxy: 'a proxy', insecure: 'ignoring certificate errors', cert: 'client certificates', key: 'client certificates',
  cacert: 'custom certificates', config: 'config files', resolve: 'custom DNS', 'connect-to': 'custom DNS',
  'unix-socket': 'Unix sockets', digest: 'digest auth', ntlm: 'NTLM auth', negotiate: 'Negotiate auth',
  'aws-sigv4': 'AWS signing', socks5: 'a proxy', 'socks5-hostname': 'a proxy', 'request-target': 'a custom request target',
};

/** Yields each option with its value, which is '' for flags. */
function* readOptions(args: string[]): Generator<[name: string, value: string]> {
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const take = (name: string) => {
      if (i + 1 >= args.length) throw new Error(`${name} needs a value after it.`);
      return args[++i];
    };
    if (arg === '--') continue;
    if (arg.startsWith('--')) {
      const name = arg.slice(2);
      const eq = name.indexOf('=');
      if (eq > 0 && LONG_WITH_VALUE.has(name.slice(0, eq))) yield [name.slice(0, eq), name.slice(eq + 1)];
      else yield [name, LONG_WITH_VALUE.has(name) ? take(arg) : ''];
    } else if (arg.startsWith('-') && arg.length > 1) {
      for (let j = 1; j < arg.length; j++) {
        const name = SHORT[arg[j]] ?? arg[j];
        if (!SHORT_WITH_VALUE.has(arg[j])) { yield [name, '']; continue; }
        yield [name, arg.slice(j + 1) || take(`-${arg[j]}`)];
        break;
      }
    } else yield ['url', arg];
  }
}

function readFormField(value: string, literal: boolean, warnings: string[]): Row {
  const eq = value.indexOf('=');
  if (eq < 0) throw new Error(`The form field "${value}" should look like name=value.`);
  const key = value.slice(0, eq);
  let content = value.slice(eq + 1);
  const field: Row = { key, value: content, enabled: true, type: 'text' };
  if (literal) return field;
  if (content.startsWith('@')) {
    const path = content.slice(1).split(';')[0].replace(/^"|"$/g, '');
    return { ...field, value: '', type: 'file', fileName: path.split(/[\\/]/).pop() };
  }
  if (content.startsWith('<')) {
    warnings.push(`The form field "${key}" is read from a file. Paste its value in the Body tab.`);
    return { ...field, value: '' };
  }
  // ;type= sets that part's content type, which FormData cannot do for text.
  content = content.replace(/;\s*type=[^;]*$/, '');
  return { ...field, value: content.replace(/^"([\s\S]*)"$/, '$1') };
}

function urlencodeData(value: string, warnings: string[]): string {
  const m = /^([^=@]*)([=@])([\s\S]*)$/.exec(value);
  if (!m) return encodeURIComponent(value);
  if (m[2] === '@') {
    warnings.push(`Data is read from the file "${m[3]}". Paste its contents in the Body tab.`);
    return '';
  }
  return (m[1] ? `${m[1]}=` : '') + encodeURIComponent(m[3]);
}

export function parseCurl(source: string): ApiRequest {
  const args = splitCommand(source.trim().replace(/^[$%>]\s+/, ''));
  const start = args.findIndex((a) => /(^|[\\/])curl(\.exe)?$/i.test(a));
  if (start < 0) throw new Error('This does not look like a cURL command. It should start with "curl".');

  const warnings: string[] = [];
  const headers: Header[] = [];
  const fields: Row[] = [];
  const unsupported = new Set<string>();
  let url = '';
  let method = '';
  let data: string | null = null;
  let query = '';
  let asQuery = false;
  let head = false;
  let upload = false;
  let json = false;

  const addData = (text: string, separator = '&') => { data = data === null ? text : data + separator + text; };
  const hasHeader = (name: string) => headers.some(([n]) => n.toLowerCase() === name);

  options: for (const [name, value] of readOptions(args.slice(start + 1))) {
    switch (name) {
      case 'url':
        if (url) warnings.push(`Only the first URL is used. Ignored: ${value}`);
        else url = value;
        break;
      case 'request': method = value.toUpperCase(); break;
      case 'header': {
        if (value.startsWith('@')) { warnings.push(`Headers in the file "${value.slice(1)}" were not loaded.`); break; }
        const m = /^([^:;]+)(?::\s*([\s\S]*)|;\s*)$/.exec(value);
        // "Name:" with nothing after it tells curl to leave that header out.
        if (m && !(value.includes(':') && !m[2])) headers.push([m[1].trim(), (m[2] ?? '').trimEnd()]);
        break;
      }
      case 'json':
        json = true;
        addData(value, '');
        break;
      case 'data': case 'data-ascii': case 'data-binary':
        if (value.startsWith('@')) {
          warnings.push(`The body is read from the file "${value.slice(1)}". Paste its contents in the Body tab.`);
          addData('');
        } else addData(value);
        break;
      case 'data-raw': addData(value); break;
      case 'data-urlencode': addData(urlencodeData(value, warnings)); break;
      case 'url-query': query += (query ? '&' : '') + (value.startsWith('+') ? value.slice(1) : urlencodeData(value, warnings)); break;
      case 'form': fields.push(readFormField(value, false, warnings)); break;
      case 'form-string': fields.push(readFormField(value, true, warnings)); break;
      case 'cookie':
        if (value.includes('=')) headers.push(['Cookie', value]);
        else warnings.push(`Cookies in the file "${value}" were not loaded.`);
        break;
      case 'user': {
        const bytes = new TextEncoder().encode(value.includes(':') ? value : `${value}:`);
        headers.push(['Authorization', `Basic ${btoa(String.fromCharCode(...bytes))}`]);
        break;
      }
      case 'oauth2-bearer': headers.push(['Authorization', `Bearer ${value}`]); break;
      case 'user-agent': if (value) headers.push(['User-Agent', value]); break;
      case 'referer': headers.push(['Referer', value.replace(/;auto$/, '')]); break;
      case 'get': asQuery = true; break;
      case 'head': head = true; break;
      case 'upload-file':
        upload = true;
        warnings.push(`The body is read from the file "${value}". Paste its contents in the Body tab.`);
        break;
      case 'next':
        warnings.push('Only the first request is used. Everything after --next was ignored.');
        break options;
      default:
        if (UNSUPPORTED[name]) unsupported.add(UNSUPPORTED[name]);
    }
  }
  if (!url) throw new Error('No URL found in this command.');
  if (unsupported.size) warnings.push(`Chrome extensions can't do this, so it was left out: ${[...unsupported].join(', ')}.`);

  if (asQuery && data !== null) { query += (query && data ? '&' : '') + data; data = null; }
  if (query) {
    const hashAt = url.indexOf('#');
    const before = hashAt < 0 ? url : url.slice(0, hashAt);
    url = `${before}${before.includes('?') ? '&' : '?'}${query}${url.slice(before.length)}`;
  }

  const hasBody = data !== null || fields.length > 0;
  if (!method) method = head ? 'HEAD' : upload ? 'PUT' : hasBody ? 'POST' : 'GET';

  if (json) {
    if (!hasHeader('content-type')) headers.push(['Content-Type', 'application/json']);
    if (!hasHeader('accept')) headers.push(['Accept', 'application/json']);
  } else if (data && !fields.length && !hasHeader('content-type')) {
    headers.push(['Content-Type', 'application/x-www-form-urlencoded']);
    if (/^\s*[[{]/.test(data) && isJson(data)) {
      warnings.push('The body is JSON, but the command has no Content-Type, so cURL sends it as a form. If the API expects JSON, change Content-Type to application/json in Headers.');
    }
  }
  return createRequest({
    method, url: withScheme(url), headers, warnings,
    text: data ?? '',
    fields: fields.length ? fields : undefined,
  });
}

// ---- request to cURL ----

const quote = (text: string) => `'${text.replace(/'/g, "'\\''")}'`;

/** The headers to write in copied code. The Content-Type Curlish adds by itself is left out when there is no body. */
export function headersToCopy(req: ApiRequest): Header[] {
  if (textBody(req) || req.body.mode === 'multipart') return effectiveHeaders(req);
  const own = req.headers.some((h) => h.enabled && h.key.trim().toLowerCase() === 'content-type');
  return effectiveHeaders(req).filter(([name]) => own || name !== 'Content-Type');
}

export function toCurl(req: ApiRequest): string {
  const url = withScheme(buildUrl(req));
  const parts = [`curl ${/[[\]{}]/.test(url) ? '--globoff ' : ''}${quote(url)}`];
  const text = textBody(req);
  const multipart = req.body.mode === 'multipart';
  const implied = text || multipart ? 'POST' : 'GET';
  if (req.method === 'HEAD') parts.push('--head');
  else if (req.method !== implied) parts.push(`-X ${quote(req.method)}`);
  for (const [name, value] of headersToCopy(req)) {
    parts.push(name === 'Cookie' ? `-b ${quote(value)}` : `-H ${quote(value ? `${name}: ${value}` : `${name};`)}`);
  }
  if (text) parts.push(`--data-raw ${quote(text)}`);
  if (multipart) {
    for (const f of req.body.fields.filter((x) => x.enabled && x.key)) {
      parts.push(f.type === 'file'
        ? `-F ${quote(`${f.key}=@${f.fileName || 'file'}`)}`
        : `--form-string ${quote(`${f.key}=${f.value}`)}`);
    }
  }
  return parts.join(' \\\n  ');
}
