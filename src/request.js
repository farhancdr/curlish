// The request model shared by the cURL parser, HAR import, editor and sender.
// Pure functions only: no DOM and no chrome.* here, so it all runs under node --test.

export const RAW_TYPES = {
  json: 'application/json',
  text: 'text/plain',
  xml: 'application/xml',
  html: 'text/html',
  javascript: 'application/javascript',
};
const FORM_TYPE = 'application/x-www-form-urlencoded';

export function emptyRequest() {
  return {
    method: 'GET',
    base: '',
    hash: '',
    params: [],
    headers: [],
    cookies: [],
    auth: { type: 'none', username: '', password: '', token: '' },
    body: { mode: 'none', raw: '', rawType: 'json', fields: [] },
    warnings: [],
  };
}

const row = (key, value, extra) => ({ key, value, enabled: true, ...extra });

// ---- query strings and url-encoded forms ----

function decode(text) {
  const spaced = text.replace(/\+/g, ' ');
  try { return decodeURIComponent(spaced); } catch { return spaced; }
}

// `raw` keeps the original encoding so an untouched pair is sent byte for byte.
// The editor deletes it as soon as the key or value is edited.
export function parsePairs(text) {
  return text.split('&').filter(Boolean).map((raw) => {
    const eq = raw.indexOf('=');
    return eq < 0
      ? row(decode(raw), '', { raw })
      : row(decode(raw.slice(0, eq)), decode(raw.slice(eq + 1)), { raw });
  });
}

export function buildPairs(rows) {
  return rows
    .filter((r) => r.enabled && (r.key || r.value))
    .map((r) => r.raw ?? `${encodeURIComponent(r.key)}=${encodeURIComponent(r.value)}`)
    .join('&');
}

export function splitUrl(url) {
  const hashAt = url.indexOf('#');
  const hash = hashAt < 0 ? '' : url.slice(hashAt);
  const rest = hashAt < 0 ? url : url.slice(0, hashAt);
  const q = rest.indexOf('?');
  return {
    base: q < 0 ? rest : rest.slice(0, q),
    params: q < 0 ? [] : parsePairs(rest.slice(q + 1)),
    hash,
  };
}

export function buildUrl(req) {
  const query = buildPairs(req.params);
  return req.base + (query ? `?${query}` : '') + req.hash;
}

export function withScheme(url) {
  return /^[a-z][a-z\d+.-]*:\/\//i.test(url) ? url : `http://${url}`;
}

// ---- cookies and auth ----

export function parseCookies(text) {
  return text.split(';').map((s) => s.trim()).filter(Boolean).map((s) => {
    const eq = s.indexOf('=');
    return eq < 0 ? row(s, '') : row(s.slice(0, eq), s.slice(eq + 1));
  });
}

export function buildCookies(rows) {
  return rows.filter((r) => r.enabled && r.key).map((r) => `${r.key}=${r.value}`).join('; ');
}

function toBase64(text) {
  return btoa(Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join(''));
}

function parseAuth(value) {
  const bearer = /^Bearer\s+(.+)$/i.exec(value);
  if (bearer) return { type: 'bearer', username: '', password: '', token: bearer[1] };
  const basic = /^Basic\s+(\S+)$/i.exec(value);
  if (!basic) return null;
  try {
    const bytes = Uint8Array.from(atob(basic[1]), (c) => c.charCodeAt(0));
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const colon = text.indexOf(':');
    if (colon < 0) return null;
    return { type: 'basic', username: text.slice(0, colon), password: text.slice(colon + 1), token: '' };
  } catch {
    return null; // Not decodable: leave it as a plain header.
  }
}

// ---- multipart ----

export function parseMultipart(text, boundary) {
  const parts = text.split(`--${boundary}`).slice(1);
  const fields = [];
  for (const part of parts) {
    if (part.startsWith('--')) break;
    const match = /^\r?\n([\s\S]*?)\r?\n\r?\n([\s\S]*)$/.exec(part);
    if (!match) return null;
    const name = /[;\s]name="([^"]*)"/i.exec(match[1]);
    if (!name) return null;
    const file = /filename="([^"]*)"/i.exec(match[1]);
    fields.push(file
      ? row(name[1], '', { type: 'file', fileName: file[1] })
      : row(name[1], match[2].replace(/\r?\n$/, ''), { type: 'text' }));
  }
  return fields.length ? fields : null;
}

// ---- building a request from a cURL command or a HAR entry ----

function rawTypeFor(contentType, text) {
  if (/json/i.test(contentType)) return 'json';
  if (/xml/i.test(contentType)) return 'xml';
  if (/html/i.test(contentType)) return 'html';
  if (/javascript/i.test(contentType)) return 'javascript';
  return isJson(text) ? 'json' : 'text';
}

/**
 * spec: { method, url, headers: [[name, value]], text?: string, fields?: row[], warnings?: string[] }
 */
export function createRequest(spec) {
  const req = emptyRequest();
  Object.assign(req, splitUrl(spec.url));
  req.method = spec.method;
  req.warnings = [...(spec.warnings ?? [])];

  let contentType = '';
  for (const [name, value] of spec.headers) {
    const lower = name.toLowerCase();
    if (lower === 'cookie') {
      req.cookies.push(...parseCookies(value));
      continue;
    }
    if (lower === 'authorization' && req.auth.type === 'none') {
      const auth = parseAuth(value);
      if (auth) { req.auth = auth; continue; }
    }
    if (lower === 'content-type') contentType = value;
    req.headers.push(row(name, value));
  }

  if (spec.fields) {
    req.body.mode = 'multipart';
    req.body.fields = spec.fields;
  } else if (spec.text) {
    readTextBody(req, spec.text, contentType);
  }
  if (req.body.mode === 'multipart') {
    // The boundary is generated when sending, so a copied one would be wrong.
    dropHeader(req, 'content-type');
    if (req.body.fields.some((f) => f.type === 'file')) {
      req.warnings.push('This request uploads a file. Choose the file again in the Body tab before sending.');
    }
  }
  return req;
}

function readTextBody(req, text, contentType) {
  const { body } = req;
  const boundary = /multipart\/form-data.*boundary="?([^";]+)"?/i.exec(contentType);
  const parts = boundary && parseMultipart(text, boundary[1]);
  if (parts) {
    body.mode = 'multipart';
    body.fields = parts;
    return;
  }
  const looksLikeJson = isJson(text) && /^\s*[[{]/.test(text);
  if (contentType.toLowerCase().includes(FORM_TYPE) && !looksLikeJson && !/[\r\n]/.test(text)) {
    body.mode = 'urlencoded';
    body.fields = parsePairs(text);
    return;
  }
  body.mode = 'raw';
  body.raw = text;
  body.rawType = rawTypeFor(contentType, text);
}

export function dropHeader(req, name) {
  req.headers = req.headers.filter((h) => h.key.toLowerCase() !== name);
}

// Chrome works these out itself for every request it sends.
const TRANSPORT = new Set([
  'host', 'content-length', 'connection', 'keep-alive', 'transfer-encoding',
  'upgrade', 'te', 'trailer', 'expect', 'proxy-connection',
]);
export const isTransportHeader = (name) => TRANSPORT.has(name.toLowerCase());

export function fromHar({ request }) {
  const headers = request.headers
    .filter((h) => !h.name.startsWith(':') && !isTransportHeader(h.name))
    .map((h) => [h.name, h.value]);
  if (request.cookies?.length && !headers.some(([n]) => n.toLowerCase() === 'cookie')) {
    headers.push(['Cookie', request.cookies.map((c) => `${c.name}=${c.value}`).join('; ')]);
  }
  const post = request.postData;
  const text = post?.text
    || (post?.params ?? []).map((p) => `${p.name}=${p.value ?? ''}`).join('&');
  const length = request.headers.find((h) => h.name.toLowerCase() === 'content-length');
  const warnings = !text && Number(length?.value) > 0
    ? ['Chrome did not share the body of this request. Add it in the Body tab before sending.']
    : [];
  return createRequest({ method: request.method, url: request.url, headers, text, warnings });
}

// ---- what actually goes on the wire ----

export function autoContentType(body) {
  if (body.mode === 'urlencoded') return FORM_TYPE;
  if (body.mode === 'raw') return RAW_TYPES[body.rawType];
  return null; // multipart: whoever sends it adds the boundary
}

export function effectiveHeaders(req) {
  let headers = req.headers.filter((h) => h.enabled && h.key.trim()).map((h) => [h.key.trim(), h.value]);
  const has = (name) => headers.some(([n]) => n.toLowerCase() === name);
  const without = (name) => headers.filter(([n]) => n.toLowerCase() !== name);

  if (req.body.mode === 'multipart') headers = without('content-type');
  const type = autoContentType(req.body);
  if (type && !has('content-type')) headers.push(['Content-Type', type]);

  const { auth } = req;
  if (auth.type !== 'none') {
    headers = without('authorization');
    headers.push(['Authorization', auth.type === 'bearer'
      ? `Bearer ${auth.token}`
      : `Basic ${toBase64(`${auth.username}:${auth.password}`)}`]);
  }
  const cookies = buildCookies(req.cookies);
  if (cookies) headers.push(['Cookie', cookies]);
  return headers;
}

export function textBody(req) {
  if (req.body.mode === 'raw') return req.body.raw;
  if (req.body.mode === 'urlencoded') return buildPairs(req.body.fields);
  return null;
}

// ---- JSON ----

export function isJson(text) {
  try { JSON.parse(text); return true; } catch { return false; }
}

// Re-indents without JSON.stringify, which would silently round large numbers such as 64-bit ids.
export function formatJson(text) {
  JSON.parse(text); // throws a helpful error when invalid
  const tokens = text.match(/"(?:\\.|[^"\\])*"|[{}[\],:]|[^\s{}[\],:"]+/g);
  let out = '';
  let depth = 0;
  const newline = () => `\n${'  '.repeat(depth)}`;
  tokens.forEach((token, i) => {
    if (token === '{' || token === '[') {
      const empty = tokens[i + 1] === '}' || tokens[i + 1] === ']';
      depth++;
      out += token + (empty ? '' : newline());
    } else if (token === '}' || token === ']') {
      depth--;
      const empty = tokens[i - 1] === '{' || tokens[i - 1] === '[';
      out += (empty ? '' : newline()) + token;
    } else if (token === ',') out += token + newline();
    else if (token === ':') out += ': ';
    else out += token;
  });
  return out;
}
