'use strict';

const { redact } = require('./sensitive-text');

function diagnostic(error, env = process.env) {
  if (!error || typeof error !== 'object') return { message: redact(String(error), env).slice(0, 1600) };
  const provider = ['requestBody','rawError','request','response','config','headers','query','detail','routine','body','data','url','options','severity'].some(k => k in error);
  const result = {};
  if (typeof error.name === 'string' && /^[a-z][a-z0-9 _.[\]-]{0,70}$/i.test(error.name)) result.name = redact(error.name, env);
  for (const key of ['code','status','statusCode']) {
    const value = error[key];
    if (Number.isFinite(value) || (typeof value === 'string' && /^[A-Z0-9_]{1,40}$/.test(value))) result[key] = typeof value === 'string' ? redact(value, env) : value;
  }
  // SDK errors can have an entire request, server reply or user input in their
  // message, stack or enumerable fields. Keep only diagnostic identifiers.
  if (!provider && error instanceof Error && typeof error.message === 'string') result.message = redact(error.message, env).slice(0,1600);
  else if (!Object.keys(result).length) result.message = 'Unclassified error';
  return result;
}
function safeErrorMessage(error, env = process.env) {
  const d = diagnostic(error, env);
  return [d.message || d.name || 'Request failed', d.code != null && 'code=' + d.code,
    (d.status ?? d.statusCode) != null && 'status=' + (d.status ?? d.statusCode)].filter(Boolean).join(' ');
}
function safeLogArg(arg, env = process.env) {
  if (arg === null || ['number','boolean','undefined'].includes(typeof arg)) return arg;
  return typeof arg === 'object' ? diagnostic(arg, env) : redact(String(arg), env);
}
const logger = Object.fromEntries(['log','info','warn','error','debug'].map(level =>
  [level,(...args) => globalThis.console[level](...args.map(arg => safeLogArg(arg)))]));
module.exports = { diagnostic, safeErrorMessage, safeLogArg, logger };
