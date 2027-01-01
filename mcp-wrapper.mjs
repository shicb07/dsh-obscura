#!/usr/bin/env node
// DSH adapter for Obscura's official stdio MCP server.
//
// It proxies JSON-RPC between DSH's MCP client and `obscura mcp`, adding:
//   1. browser_pdf: DSH cannot render embedded resources -> save PDF to disk,
//      return a text path and a standards-compliant file:// resource_link.
//   2. browser_links: use browser_evaluate with a 30s timeout instead of the
//      upstream tool's short internal timeout.
//   3. browser_press_key: add common default actions (Tab/Shift+Tab, Enter,
//      Backspace, single characters) because Obscura only dispatches synthetic
//      JS key events.
//   4. browser_evaluate: default timeoutMs to 30s when omitted.
//
// DSH adaptation approach is based on fnan4102-gif/dsh-obscura-mcp (MIT).
// See THIRD_PARTY_NOTICES.md. This implementation adds Windows binary/font
// discovery, configurable env options, pathToFileURL for PDF links, and
// process lifecycle handling.
import { spawn } from 'node:child_process';
import readline from 'node:readline';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { pathToFileURL } from 'node:url';

const IS_WINDOWS = process.platform === 'win32';

function enabled(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return !['0', 'false', 'no', 'off'].includes(String(value).trim().toLowerCase());
}

function positiveInt(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
}

function isFile(candidate) {
  try {
    return fs.statSync(candidate).isFile();
  } catch {
    return false;
  }
}

function isDirectory(candidate) {
  try {
    return fs.statSync(candidate).isDirectory();
  } catch {
    return false;
  }
}

function findOnPath(command) {
  const pathEnv = process.env.PATH || '';
  const exts = IS_WINDOWS
    ? (process.env.PATHEXT || '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
    : [''];
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    for (const ext of exts) {
      const candidate = path.join(dir, command + ext);
      if (isFile(candidate)) return candidate;
    }
  }
  return null;
}

// Resolution order: OBSCURA_BIN, known local installs, then PATH.
function resolveObscura() {
  const explicit = process.env.OBSCURA_BIN;
  if (explicit) {
    const hasSeparator = explicit.includes('/') || explicit.includes('\\');
    if (hasSeparator || path.isAbsolute(explicit)) return path.resolve(explicit);
    return findOnPath(explicit) || explicit;
  }
  const localCandidates = IS_WINDOWS
    ? [
        'D:\\software\\obscura\\obscura.exe',
        path.join(os.homedir(), 'obscura', 'obscura.exe'),
      ]
    : [
        path.join(os.homedir(), '.local', 'bin', 'obscura'),
        '/usr/local/bin/obscura',
      ];
  for (const candidate of localCandidates) {
    if (isFile(candidate)) return candidate;
  }
  return findOnPath('obscura') || (IS_WINDOWS ? 'obscura.exe' : 'obscura');
}

function detectFontDir() {
  if (process.env.OBSCURA_FONT_DIR) return process.env.OBSCURA_FONT_DIR;
  const candidates = IS_WINDOWS
    ? [path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts')]
    : [
        '/usr/share/fonts/opentype/noto',
        '/usr/share/fonts/truetype/noto',
        '/usr/share/fonts/noto-cjk',
        '/usr/share/fonts/google-noto-cjk',
        '/system/fonts',
        '/usr/local/share/fonts',
      ];
  for (const candidate of candidates) {
    if (isDirectory(candidate)) return candidate;
  }
  return null;
}

function hostTimeZone() {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz) return tz;
  } catch {
    // fall through
  }
  return 'UTC';
}

const CHILD = resolveObscura();
const FONT_DIR = detectFontDir();
const CHILD_ARGS = ['mcp'];
if (enabled(process.env.OBSCURA_ALLOW_PRIVATE_NETWORK, true)) {
  CHILD_ARGS.push('--allow-private-network');
}
if (enabled(process.env.OBSCURA_SLIM, false)) {
  CHILD_ARGS.push('--slim');
}
if (process.env.OBSCURA_PROXY) {
  CHILD_ARGS.push('--proxy', process.env.OBSCURA_PROXY);
}
if (process.env.OBSCURA_USER_AGENT) {
  CHILD_ARGS.push('--user-agent', process.env.OBSCURA_USER_AGENT);
}
if (enabled(process.env.OBSCURA_STEALTH, false)) {
  CHILD_ARGS.push('--stealth');
}
if (process.env.OBSCURA_IDENTITY) {
  CHILD_ARGS.push('--identity', process.env.OBSCURA_IDENTITY);
}
if (FONT_DIR) {
  CHILD_ARGS.push('--font-dir', FONT_DIR);
}

const PDF_DIR = process.env.OBSCURA_PDF_DIR || path.join(os.homedir(), 'obscura-pdf');
const EVAL_TIMEOUT = positiveInt(process.env.OBSCURA_EVAL_TIMEOUT_MS, 30000);
const CHILD_TIMEOUT = positiveInt(process.env.OBSCURA_CHILD_TIMEOUT_MS, 120000);
const TZ = process.env.OBSCURA_TIMEZONE || hostTimeZone();
const DEBUG_LOG = process.env.OBSCURA_DEBUG_LOG;

function debugLog(line) {
  if (!DEBUG_LOG) return;
  try {
    fs.appendFileSync(DEBUG_LOG, `${new Date().toISOString()} ${line}\n`);
  } catch {
    // Diagnostics must never break the MCP stream.
  }
}

function localStamp() {
  const now = new Date();
  const ms = String(now.getMilliseconds()).padStart(3, '0');
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(now);
    const v = Object.fromEntries(parts.map((p) => [p.type, p.value]));
    return `${v.year}${v.month}${v.day}${v.hour}${v.minute}${v.second}${ms}`;
  } catch {
    return now.toISOString().replace(/[-:TZ.]/g, '').slice(0, 17);
  }
}

const child = spawn(CHILD, CHILD_ARGS, {
  cwd: isFile(CHILD) ? path.dirname(CHILD) : undefined,
  env: { ...process.env, OBSCURA_TIMEZONE: TZ },
  stdio: ['pipe', 'pipe', 'pipe'],
  windowsHide: true,
});
debugLog(`spawn ${CHILD} ${CHILD_ARGS.join(' ')}`);

let childExited = false;
let wseq = 0;
const pending = new Map();

function failPending(error) {
  for (const entry of pending.values()) {
    clearTimeout(entry.timer);
    entry.reject(error);
  }
  pending.clear();
}

child.on('error', (error) => {
  process.stderr.write(`[dsh-obscura] failed to start "${CHILD}": ${error.message}\n`);
  debugLog(`spawn error: ${error.message}`);
  failPending(error);
  process.exit(1);
});

child.on('exit', (code, signal) => {
  childExited = true;
  failPending(new Error(`Obscura process exited (${code ?? signal ?? 'unknown'})`));
  process.exit(code ?? 1);
});

child.stderr.on('data', (chunk) => {
  process.stderr.write(chunk);
});

child.stdin.on('error', (error) => {
  failPending(error);
});

function callChild(method, params) {
  return new Promise((resolve, reject) => {
    if (childExited || !child.stdin.writable) {
      reject(new Error('Obscura process is not running'));
      return;
    }
    const id = `__dsh_obscura_${++wseq}`;
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Obscura call timed out after ${CHILD_TIMEOUT} ms: ${method}`));
    }, CHILD_TIMEOUT);
    pending.set(id, { resolve, reject, timer });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n', (error) => {
      if (error) {
        clearTimeout(timer);
        pending.delete(id);
        reject(error);
      }
    });
  });
}

async function tool(name, args) {
  const response = await callChild('tools/call', { name, arguments: args });
  if (response.error) throw new Error(response.error.message || JSON.stringify(response.error));
  return response.result;
}

function textOf(result) {
  return (result.content || [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('\n');
}

const rlChild = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
rlChild.on('line', (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    process.stderr.write(`[dsh-obscura] non-JSON output from obscura: ${line}\n`);
    return;
  }
  if (message.id !== undefined && pending.has(message.id)) {
    const entry = pending.get(message.id);
    pending.delete(message.id);
    clearTimeout(entry.timer);
    entry.resolve(message);
    return;
  }
  if (message.result && Array.isArray(message.result.tools)) {
    debugLog(`child tools/list: ${message.result.tools.length} tools`);
  }
  process.stdout.write(line + '\n');
});

// ---- browser_press_key: synthetic key events plus common default actions ----
function emulationScript(key, selector) {
  return `(function(){
  var key=${JSON.stringify(key)}, sel=${JSON.stringify(selector || null)};
  var el = sel ? document.querySelector(sel) : document.activeElement;
  function tabbable(){
    var ns=document.querySelectorAll('a[href],button,input,select,textarea,[tabindex]'),l=[];
    for(var i=0;i<ns.length;i++){var n=ns[i];
      if(n.disabled||n.tabIndex<0)continue;
      if(n.offsetParent===null&&n!==document.activeElement)continue;
      l.push(n);}
    return l;
  }
  function insert(t){
    if(el&&(el.tagName==='INPUT'||el.tagName==='TEXTAREA')){
      try{var s=el.selectionStart||0,e=el.selectionEnd||0;el.setRangeText(t,s,e,'end');}
      catch(_){el.value=(el.value||'')+t;}
      el.dispatchEvent(new Event('input',{bubbles:true}));return true;}
    if(el&&el.isContentEditable){document.execCommand('insertText',false,t);return true;}
    return false;
  }
  if(key==='Tab'||key==='Shift+Tab'){
    var l=tabbable();if(!l.length)return 'no tabbable elements';
    if(sel&&el&&el.focus)el.focus();
    var i=l.indexOf(document.activeElement);
    var n=key==='Tab'?(i<0?l[0]:l[(i+1)%l.length]):(i<=0?l[l.length-1]:l[i-1]);
    n.focus();return 'focus -> '+n.tagName+(n.id?'#'+n.id:'');
  }
  if(!el)return 'no focused target';
  if(key==='Enter'){
    if(el.tagName==='TEXTAREA'){insert('\\n');return 'newline inserted';}
    if(el.tagName==='BUTTON'||el.tagName==='A'||(el.tagName==='INPUT'&&/^(submit|button|image|reset)$/.test(el.type))){el.click();return 'clicked '+el.tagName;}
    if(el.form){el.form.requestSubmit?el.form.requestSubmit():el.form.submit();return 'form submitted';}
    return 'no default action';
  }
  if(key==='Backspace'){
    if(el.tagName==='INPUT'||el.tagName==='TEXTAREA'){
      try{var s=el.selectionStart||0,e=el.selectionEnd||0;
        if(s===e&&s>0)s-=1;
        el.setRangeText('',s,e,'end');}
      catch(_){el.value=(el.value||'').slice(0,-1);}
      el.dispatchEvent(new Event('input',{bubbles:true}));return 'backspace';}
    if(el.isContentEditable){document.execCommand('delete');return 'backspace';}
    return 'no default action';
  }
  if(key.length===1){return insert(key)?('typed '+key):'no default action';}
  return 'no default action';
})()`;
}

async function handlePressKey(args) {
  const base = await tool('browser_press_key', args);
  if (base.isError) return base;
  let note = '';
  try {
    const em = await tool('browser_evaluate', {
      expression: emulationScript(args.key, args.selector),
      timeoutMs: EVAL_TIMEOUT,
    });
    note = ' | default: ' + (em.isError ? 'error: ' : '') + textOf(em);
  } catch (error) {
    note = ' | default: skipped (' + error.message + ')';
  }
  return { content: [{ type: 'text', text: textOf(base) + note }] };
}

// ---- browser_links: evaluate with a longer timeout ----
async function handleLinks(args) {
  const requested = Number(args.limit);
  const limit = Number.isFinite(requested) ? Math.max(0, Math.floor(requested)) : 100;
  const internalOnly = args.internal_only === true;
  const js = `(function(){
    var out=[],seen=new Set(),as=document.querySelectorAll('a[href]');
    for(var i=0;i<as.length;i++){var a=as[i],h=a.href||'';
      if(!h||h==='#'||h.indexOf('javascript:')===0)continue;
      if(seen.has(h))continue;seen.add(h);
      var t=(a.innerText||a.textContent||'').trim().replace(/\\s+/g,' ').slice(0,200);
      out.push({text:t,href:h});}
    return {origin:location.origin,links:out};
  })()`;
  const result = await tool('browser_evaluate', { expression: js, timeoutMs: EVAL_TIMEOUT });
  if (result.isError) return result;
  let data;
  try {
    data = JSON.parse(textOf(result));
  } catch {
    return result;
  }
  let links = data.links || [];
  if (internalOnly) {
    links = links.filter((link) => {
      try {
        return new URL(link.href).origin === data.origin;
      } catch {
        return false;
      }
    });
  }
  links = links.slice(0, limit);
  const text = links.length
    ? links.map((link) => JSON.stringify({ text: link.text, href: link.href })).join('\n')
    : 'No links found.';
  return { content: [{ type: 'text', text }] };
}

// ---- browser_pdf: save embedded PDF to disk and return a resource link ----
async function handlePdf(args) {
  const result = await tool('browser_pdf', args);
  if (result.isError) return result;
  const block = (result.content || []).find(
    (item) => item.type === 'resource' && item.resource && item.resource.blob,
  );
  if (!block) return result;
  const buffer = Buffer.from(block.resource.blob, 'base64');
  fs.mkdirSync(PDF_DIR, { recursive: true });
  const stamp = localStamp();
  let file = path.join(PDF_DIR, `obscura-${stamp}.pdf`);
  for (let n = 1; fs.existsSync(file); n += 1) {
    file = path.join(PDF_DIR, `obscura-${stamp}-${n}.pdf`);
  }
  fs.writeFileSync(file, buffer);
  return {
    content: [
      { type: 'text', text: `PDF saved: ${file} (${buffer.length} bytes)` },
      {
        type: 'resource_link',
        name: path.basename(file),
        uri: pathToFileURL(file).href,
        mimeType: 'application/pdf',
        size: buffer.length,
      },
    ],
  };
}

const HANDLERS = {
  browser_press_key: handlePressKey,
  browser_links: handleLinks,
  browser_pdf: handlePdf,
};

const rlIn = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rlIn.on('line', async (line) => {
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  debugLog(`in <- ${message.method || 'response'}${message.params && message.params.name ? ' ' + message.params.name : ''}`);

  if (message.method === 'tools/call' && message.params && HANDLERS[message.params.name]) {
    try {
      const result = await HANDLERS[message.params.name](message.params.arguments || {});
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result }) + '\n');
    } catch (error) {
      process.stdout.write(JSON.stringify({
        jsonrpc: '2.0',
        id: message.id,
        result: {
          content: [{ type: 'text', text: 'Error: ' + error.message }],
          isError: true,
        },
      }) + '\n');
    }
    return;
  }

  if (message.method === 'tools/call' && message.params && message.params.name === 'browser_evaluate') {
    const args = message.params.arguments || {};
    if (args.timeoutMs == null) {
      message.params.arguments = { ...args, timeoutMs: EVAL_TIMEOUT };
    }
  }

  if (childExited || !child.stdin.writable) {
    process.stdout.write(JSON.stringify({
      jsonrpc: '2.0',
      id: message.id,
      error: { code: -32000, message: 'Obscura process is not running' },
    }) + '\n');
    return;
  }
  child.stdin.write(JSON.stringify(message) + '\n');
});

rlIn.on('close', () => {
  if (!childExited) {
    try {
      child.stdin.end();
    } catch {
      // already closed
    }
  }
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    try {
      child.kill();
    } catch {
      // already exited
    }
    process.exit(0);
  });
}
