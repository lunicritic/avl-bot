const fs = require("fs/promises");
const path = require("path");
const { createHash, randomUUID } = require("crypto");
const { spawn } = require("child_process");
const { AsyncLocalStorage } = require("node:async_hooks");

const renderContext = new AsyncLocalStorage();
function renderSignal(timeoutMs) {
  const timeout = AbortSignal.timeout(timeoutMs);
  const signal = renderContext.getStore()?.signal;
  return signal ? AbortSignal.any([signal, timeout]) : timeout;
}
async function checkedRenderInput(file) {
  const check = renderContext.getStore()?.checkInput;
  return check ? check(file) : file;
}
function renderEnvironment() {
  const allowed = /^(?:PATH|PATHEXT|SYSTEMROOT|WINDIR|COMSPEC|HOME|USERPROFILE|APPDATA|LOCALAPPDATA|TMP|TEMP|TMPDIR|LANG|LC_\w+|LD_LIBRARY_PATH|CUDA_VISIBLE_DEVICES|NVIDIA_VISIBLE_DEVICES|NVIDIA_DRIVER_CAPABILITIES|XDG_(?:CACHE_HOME|CONFIG_HOME|DATA_HOME|RUNTIME_DIR))$/i;
  return Object.fromEntries(Object.entries(process.env).filter(([name]) => allowed.test(name)));
}

const ROOT = path.resolve(__dirname, "../..");
const hash = (value) => createHash("sha256").update(typeof value === "string" || Buffer.isBuffer(value) ? value : JSON.stringify(value)).digest("hex");
const readJson = async (file) => JSON.parse(await fs.readFile(file, "utf8"));
async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify(value, null, 2)}\n`, { flag: "wx" });
  try { await fs.rename(temp, file); } finally { await fs.rm(temp, { force: true }); }
}
function safeId(value) {
  if (typeof value !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value)) throw new Error("Invalid id; use 1-80 letters, digits, underscores or hyphens.");
  return value;
}
async function withLock(directory, fn) {
  await fs.mkdir(directory, { recursive: true });
  const lock = path.join(directory, ".lock");
  let handle;
  try { handle = await fs.open(lock, "wx"); }
  catch (error) { if (error.code === "EEXIST") throw new Error(`GFX work is already running in ${directory}. Inspect a stale .lock only after its process has exited.`); throw error; }
  try { await handle.writeFile(JSON.stringify({ pid: process.pid, started_at: new Date().toISOString() })); return await fn(); }
  finally { await handle.close(); await fs.rm(lock, { force: true }); }
}

function runProcess(executable, args, { timeoutMs = 600000 } = {}) {
  return new Promise((resolve, reject) => {
    const signal = renderSignal(timeoutMs);
    signal.throwIfAborted();
    const child = spawn(executable, args, { windowsHide: true, shell: false, env: renderEnvironment() });
    let output = "";
    const collect = (chunk) => { output = (output + chunk.toString()).slice(-16000); };
    child.stdout.on("data", collect);
    child.stderr.on("data", collect);
    const abort = () => child.kill("SIGKILL");
    signal.addEventListener("abort", abort, { once: true });
    child.on("error", (error) => {
      signal.removeEventListener("abort", abort);
      reject(new Error(`Cannot start ${executable}: ${error.message}`));
    });
    child.on("close", (code) => {
      signal.removeEventListener("abort", abort);
      if (signal.aborted) return reject(signal.reason);
      if (code !== 0) reject(new Error(`Production process failed (${code}): ${output}`));
      else resolve(output);
    });
  });
}

// Credentials are attached only to the exact Roblox API origin, never CDN redirects.
class Downloader {
  constructor({ fetchImpl = fetch, maxBytes = 80 * 1024 * 1024, sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) } = {}) {
    this.fetch = fetchImpl; this.maxBytes = maxBytes; this.sleep = sleep;
  }
  async bytes(input, { headers = {}, method = "GET", body, hosts } = {}) {
    let url = new URL(input);
    const originalOrigin = url.origin;
    for (let attempt = 0, redirects = 0; attempt < 4;) {
      if (url.protocol !== "https:" || url.username || url.password ||
        !(hosts || ["roblox.com", "rbxcdn.com", "cdn.discordapp.com", "media.discordapp.net"]).some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))) {
        throw new Error(`Unsupported asset URL host: ${url.hostname}`);
      }
      const response = await this.fetch(url.toString(), {
        method, body, headers: url.origin === originalOrigin ? headers : {}, redirect: "manual", signal: renderSignal(30000)
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        await response.body?.cancel();
        if (++redirects > 5) throw new Error("Too many asset redirects.");
        url = new URL(response.headers.get("location"), url); continue;
      }
      if ([429, 500, 502, 503, 504].includes(response.status) && ++attempt < 4) {
        await response.body?.cancel();
        const retryAfter = Number(response.headers.get("retry-after"));
        await this.sleep(Math.min(5000, retryAfter > 0 ? retryAfter * 1000 : 500 * 2 ** attempt)); continue;
      }
      if (!response.ok) {
        await response.body?.cancel();
        const error = new Error(`Asset request to ${url.hostname} failed: HTTP ${response.status}.`);
        error.status = response.status; throw error;
      }
      if (Number(response.headers.get("content-length")) > this.maxBytes) { await response.body?.cancel(); throw new Error("Asset exceeds download size limit."); }
      const chunks = []; let total = 0;
      for await (const chunk of response.body) {
        total += chunk.length;
        if (total > this.maxBytes) throw new Error("Asset exceeds download size limit.");
        chunks.push(chunk);
      }
      return Buffer.concat(chunks);
    }
    throw new Error("Asset retries exhausted.");
  }
  async json(url, options) { return JSON.parse((await this.bytes(url, options)).toString("utf8")); }
  async cached(url, directory, options) {
    await fs.mkdir(directory, { recursive: true });
    const file = path.join(directory, hash(url));
    try { await fs.access(file); return file; } catch { /* cache miss */ }
    const bytes = await this.bytes(url, options);
    const temp = `${file}.${randomUUID()}.tmp`;
    await fs.writeFile(temp, bytes);
    try { await fs.rename(temp, file); } finally { await fs.rm(temp, { force: true }); }
    return file;
  }
}

module.exports = { renderContext, checkedRenderInput, Downloader, ROOT, hash, readJson, runProcess, safeId, withLock, writeJson };
