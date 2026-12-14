(function () {
function deepMerge(target, src) {
  if (src == null || typeof src !== "object") return target;
  for (const k of Object.keys(src)) {
    if (k === "__proto__" || k === "constructor" || k === "prototype") continue;
    const v = src[k];
    if (v && typeof v === "object" && !Array.isArray(v) &&
        target[k] && typeof target[k] === "object" && !Array.isArray(target[k])) {
      deepMerge(target[k], v);
    } else {
      target[k] = v;
    }
  }
  return target;
}

function applyPatch(base, path, data) {
  let node = base;
  for (let i = 0; i < path.length; i++) {
    const key = path[i];
    if (key === "__proto__" || key === "constructor" || key === "prototype") return;
    node = node[key];
    if (node == null) return;
  }
  deepMerge(node, data);
}

function foldMultipart(text) {
  const segments = text.split("--graphql");
  const objects = [];
  for (const seg of segments) {
    const start = seg.indexOf("{");
    if (start === -1) continue;
    let depth = 0, end = -1, inStr = false, esc = false;
    for (let j = start; j < seg.length; j++) {
      const c = seg[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
      } else if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}") { depth--; if (depth === 0) { end = j; break; } }
    }
    if (end === -1) continue;
    try { objects.push(JSON.parse(seg.slice(start, end + 1))); } catch (e) { /* skip */ }
  }
  if (objects.length === 0) return null;
  const base = objects[0];
  // @defer incremental `path` is relative to the response data root.
  const root = base.data || base;
  for (let k = 1; k < objects.length; k++) {
    const inc = objects[k].incremental;
    if (!Array.isArray(inc)) continue;
    for (const patch of inc) applyPatch(root, patch.path || [], patch.data);
  }
  delete base.incremental;
  delete base.hasNext;
  return base;
}

function decodeBody(text, contentType) {
  if (contentType && contentType.indexOf("multipart") !== -1) return foldMultipart(text);
  try { return JSON.parse(text); } catch (e) { return null; }
}

// Coinbase reports `staking.summary.totalStakedPercent` as a decimal in 0–1, so
// scale it to a percent. A value that is present but not a number (blank, junk)
// means "unknown", not zero, so it has to come out as null.
function stakedPercent(node) {
  const raw = ((node.asset.staking || {}).summary || {}).totalStakedPercent;
  const decimal = raw != null ? parseFloat(raw) : NaN;
  return Number.isFinite(decimal) ? String(decimal * 100) : null;
}

function nativeValue(account, field) {
  const raw = ((account || {})[field] || {}).value;
  return raw != null ? parseFloat(raw) : NaN;
}

// Splits a cash asset's accounts into the locked share (funds lent through DeFi
// Lend, reported through `totalStakedPercent`) and the share still held after
// pending sends. Uses native-currency values because cash accounts carry no
// crypto balance; the ratios are dimensionless.
function splitLockedAndPendingShares(node) {
  const accounts = node.asset.accounts;
  if (!Array.isArray(accounts)) return { percent: null, keep: 1 };

  let total = 0;
  let locked = 0;
  let pending = 0;
  for (const account of accounts) {
    const value = nativeValue(account, "totalBalanceInNativeCurrency");
    // Skipped, not counted as zero — a zero in the total overstates the locked share.
    if (!Number.isFinite(value)) continue;
    total += value;
    if (account.allowWithdrawals === false) {
      locked += value;
      continue;
    }
    const available = nativeValue(account, "availableBalanceInNativeCurrency");
    if (Number.isFinite(available) && available < value) {
      pending += value - Math.max(available, 0);
    }
  }

  const remaining = total - pending;
  return {
    percent: locked > 0 && remaining > 0 ? String(Math.min((locked / remaining) * 100, 100)) : null,
    keep: total > 0 ? remaining / total : 1
  };
}

// Writes at most 8 decimal places. It rounds to the 15 digits a float holds,
// then cuts at 8 places, so a float error such as 0.28999999999999998 reads as
// 0.29 before the cut. When the digits after the 8th place are all 9 up to the
// 15th digit, the result can go up by one unit, as 12345.99999999999 does. From
// 1,000,000 a float holds fewer than 8 places, so the last place is the nearest
// value.
function truncatedDecimal(value) {
  const text = value < 1e-6 ? value.toFixed(15) : value.toPrecision(15);
  if (text.indexOf("e") !== -1) return String(Math.floor(value));
  const pointIndex = text.indexOf(".");
  if (pointIndex === -1) return text;
  return text.slice(0, pointIndex + 9).replace(/\.?0+$/, "");
}

function scaleBalance(balance, keep) {
  if (!(keep < 1)) return balance;
  const kept = Math.max(keep, 0);
  return Object.assign({}, balance, {
    amount: truncatedDecimal(parseFloat(balance.amount) * kept),
    notional: truncatedDecimal(parseFloat(balance.notional) * kept)
  });
}

function isEmptyBalance(balance) {
  return parseFloat(balance.amount) === 0 && parseFloat(balance.notional) === 0;
}

// Parses a folded GraphQL response connection into balances.
// Returns { status: "complete", balances, currency } or { status: "incomplete" }.
function parseConnection(folded, field, op, displayCurrency) {
  const viewer = folded && folded.data && folded.data.viewer;
  if (!viewer) return { status: "incomplete" };
  const conn = viewer[field];
  if (!conn || !Array.isArray(conn.edges)) return { status: "incomplete" };

  // The whole account is denominated in one fiat — the currency we REQUEST
  // (nativeCurrency), which is also the basis Coinbase computes `notional`
  // (totalBalanceFiat) in. So `displayCurrency` is applied uniformly to every
  // row, crypto and cash alike. Fallback (no requested currency supplied, e.g.
  // pure parse tests): crypto reports its own currency (default "USD"); cash
  // has none.
  let currency = displayCurrency || null;
  if (!currency && field === "cryptoAssets") {
    const unreal = (((viewer.oneDayCryptoPerformance || {}).returns || {}).unrealized || {});
    currency = (unreal.value || {}).currency || "USD";
  }

  const now = new Date().toISOString();
  const balances = [];
  for (const edge of conn.edges) {
    const node = edge && edge.node;
    const asset = node && node.asset && node.asset.asset;
    if (!asset || typeof asset !== "object") continue; // drops TiersCurrency/malformed
    const amount = (node.totalBalanceCrypto || {}).amount || "0";
    const notional = (node.totalBalanceFiat || {}).amount || "0";
    const cash = field === "cryptoAssets" ? null : splitLockedAndPendingShares(node);
    const balance = scaleBalance({
      key: asset.displaySymbol || asset.platformName || "",
      label: asset.name || "",
      amount: amount,
      notional: notional,
      currency: currency,
      totalStakedPercent: cash ? cash.percent : stakedPercent(node),
      precision: null,
      extractedAt: now
    }, cash ? cash.keep : 1);
    if (!isEmptyBalance(balance)) balances.push(balance);
  }
  return { status: "complete", balances: balances, currency: currency };
}

function isChallenge(status, headers, bodyText) {
  if (status === 403 || status === 429) return true;
  if (headers && headers.get && headers.get("cf-mitigated")) return true;
  if (typeof bodyText === "string" && bodyText.indexOf("_cf_chl_opt") !== -1) return true;
  if (typeof window !== "undefined" && window._cf_chl_opt) return true;
  if (typeof document !== "undefined" && document.querySelector('div[class="ch-title-zone"]')) return true;
  return false;
}

// Bounded fetch: aborts after timeoutMs so a stalled/throttled request fails
// fast instead of hanging until the native runner's outer ceiling. An abort
// surfaces as a retryable BALANCES_INDETERMINATE rather than an opaque hang.
async function fetchWithTimeout(url, opts, timeoutMs, op) {
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, timeoutMs);
  try {
    return await fetch(url, Object.assign({}, opts, { signal: controller.signal }));
  } catch (e) {
    if (e && e.name === "AbortError") {
      throw new Error("BALANCES_INDETERMINATE: " + op + " — replay timed out after " + timeoutMs + "ms");
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

const REPLAY_TIMEOUT_MS = 8000;

// POSTs a full query document. Throws CHALLENGE_PRESENT on a Cloudflare
// challenge, which the native runner retries on.
async function postGraphQL(operationName, query, variables) {
  const url = "https://www.coinbase.com/graphql/query?operationName=" + encodeURIComponent(operationName);
  const resp = await fetchWithTimeout(url, {
    method: "POST",
    credentials: "include",
    headers: {
      "content-type": "application/json",
      accept: "application/json",
      "x-apollo-operation-name": operationName,
      "apollo-require-preflight": "true"
    },
    body: JSON.stringify({ operationName: operationName, query: query, variables: variables || {} })
  }, REPLAY_TIMEOUT_MS, operationName);
  const text = await resp.text();
  if (isChallenge(resp.status, resp.headers, text)) throw new Error("CHALLENGE_PRESENT");
  return { folded: decodeBody(text, resp.headers.get("content-type")), headers: resp.headers, status: resp.status };
}

async function replay(spec) {
  const base = "https://www.coinbase.com/graphql/query?operationName=" + encodeURIComponent(spec.operationName);
  // Persisted-query GET.
  const ext = encodeURIComponent(JSON.stringify({ persistedQuery: { version: 1, sha256Hash: spec.sha256Hash } }));
  const vars = encodeURIComponent(JSON.stringify(spec.variables || {}));
  const getUrl = base + "&variables=" + vars + "&extensions=" + ext;
  // Coinbase's GraphQL enforces Apollo CSRF prevention: a "simple" CORS request
  // (only `accept`) is rejected with HTTP 400 "potential Cross-Site Request
  // Forgery". Sending a non-empty `x-apollo-operation-name` (and
  // `apollo-require-preflight`) marks the request non-simple and satisfies the
  // check — this is what Coinbase's own SPA sends.
  const headers = {
    accept: "application/json",
    "x-apollo-operation-name": spec.operationName,
    "apollo-require-preflight": "true"
  };
  let resp = await fetchWithTimeout(getUrl, { method: "GET", credentials: "include", headers: headers }, REPLAY_TIMEOUT_MS, spec.operationName);
  let text = await resp.text();
  if (isChallenge(resp.status, resp.headers, text)) { throw new Error("CHALLENGE_PRESENT"); }
  let folded = decodeBody(text, resp.headers.get("content-type"));
  const notFound = folded && folded.errors &&
    folded.errors.some(e => (e.message || "").indexOf("PersistedQueryNotFound") !== -1 ||
                            (e.extensions || {}).code === "PERSISTED_QUERY_NOT_FOUND");
  if (folded && !notFound) return { folded: folded, headers: resp.headers, status: resp.status };

  // POST fallback (full document). Only possible when a `query` document was
  // harvested. The captured session used persisted GET exclusively, so `query`
  // is currently null — in that case the persisted hash has rotated and the
  // constants file must be refreshed (re-run the probe / Task 0).
  if (!spec.query) {
    throw new Error("BALANCES_INDETERMINATE: " + spec.operationName + " — could not load a complete response");
  }
  return postGraphQL(spec.operationName, spec.query, spec.variables);
}

const AVAILABILITY_OPERATION = "SpotPositionsAvailabilityQuery";
const AVAILABILITY_QUERY = "query " + AVAILABILITY_OPERATION +
  " { viewer { spotPositions(first: 500, cashFilter: CASH_FILTER_NON_CASH) { edges { node { asset {" +
  " ... on ViewerAsset { asset { displaySymbol platformName }" +
  " accounts { allowWithdrawals totalBalance { value } availableBalance { value } } } } } }" +
  " pageInfo { hasNextPage } } } }";

const AMBIGUOUS_ASSET_ACCOUNTS = [];

// Every failure, a 403 or 429 included, is BALANCES_INDETERMINATE and never
// CHALLENGE_PRESENT: this request has no page for the user to solve.
async function fetchAccountAvailability() {
  const folded = await postGraphQL(AVAILABILITY_OPERATION, AVAILABILITY_QUERY)
    .then(
      function (posted) {
        return posted.folded;
      },
      function () {
        return null;
      }
    );
  const positions = (((folded || {}).data || {}).viewer || {}).spotPositions || {};
  const edges = positions.edges;
  if (!Array.isArray(edges) || (folded.errors && folded.errors.length)) {
    throw new Error("BALANCES_INDETERMINATE: " + AVAILABILITY_OPERATION + " — could not load account availability");
  }

  const accountsByKey = new Map();
  for (const edge of edges) {
    const viewerAsset = ((edge || {}).node || {}).asset || {};
    const key = (viewerAsset.asset || {}).displaySymbol || (viewerAsset.asset || {}).platformName;
    if (!key || !Array.isArray(viewerAsset.accounts)) continue;
    accountsByKey.set(key, accountsByKey.has(key) ? AMBIGUOUS_ASSET_ACCOUNTS : viewerAsset.accounts);
  }
  return {
    accountsByKey: accountsByKey,
    hasMorePositions: (positions.pageInfo || {}).hasNextPage === true
  };
}

function isPlainDecimal(value) {
  return typeof value === "string" && /^\d+(\.\d+)?$/.test(value);
}

// Exact subtraction on decimal strings, clamped at "0". Digit by digit because
// older WebViews have no BigInt.
function subtractDecimal(minuend, subtrahend) {
  if (!isPlainDecimal(minuend) || !isPlainDecimal(subtrahend)) return minuend;
  const minuendParts = minuend.split(".");
  const subtrahendParts = subtrahend.split(".");
  const integerLength = Math.max(minuendParts[0].length, subtrahendParts[0].length);
  const fractionLength = Math.max((minuendParts[1] || "").length, (subtrahendParts[1] || "").length);
  const minuendDigits = minuendParts[0].padStart(integerLength, "0") +
    (minuendParts[1] || "").padEnd(fractionLength, "0");
  const subtrahendDigits = subtrahendParts[0].padStart(integerLength, "0") +
    (subtrahendParts[1] || "").padEnd(fractionLength, "0");
  if (minuendDigits <= subtrahendDigits) return "0";
  let difference = "";
  let borrow = 0;
  for (let index = minuendDigits.length - 1; index >= 0; index--) {
    let digit = minuendDigits.charCodeAt(index) - subtrahendDigits.charCodeAt(index) - borrow;
    borrow = digit < 0 ? 1 : 0;
    if (borrow) digit += 10;
    difference = digit + difference;
  }
  const whole = difference.slice(0, integerLength).replace(/^0+(?=\d)/, "");
  const fraction = difference.slice(integerLength).replace(/0+$/, "");
  return fraction ? whole + "." + fraction : whole;
}

function isNegativeDecimal(value) {
  return typeof value === "string" && /^-\d+(\.\d+)?$/.test(value);
}

function isMalformedDecimal(value) {
  return typeof value === "string" && !isPlainDecimal(value);
}

function pendingAmount(account) {
  if (!account || account.allowWithdrawals === false) return "0";
  const total = (account.totalBalance || {}).value;
  const reported = (account.availableBalance || {}).value;
  const available = isNegativeDecimal(reported) ? "0" : reported;
  if (isPlainDecimal(total) && isPlainDecimal(available)) return subtractDecimal(total, available);
  if (isMalformedDecimal(total) || isMalformedDecimal(available)) {
    bc("availability", "account balance is not a plain decimal, left uncorrected");
  }
  return "0";
}

function withoutPendingSendsOnRow(balance, accounts) {
  const pendingAmounts = accounts.map(pendingAmount).filter(function (pending) {
    return pending !== "0";
  });
  if (pendingAmounts.length === 0) return balance;
  if (!isPlainDecimal(balance.amount)) {
    bc("availability", "amount is not a plain decimal, left uncorrected");
    return balance;
  }
  const amount = pendingAmounts.reduce(subtractDecimal, balance.amount);
  const kept = parseFloat(amount) / parseFloat(balance.amount);
  return Object.assign({}, balance, {
    amount: amount,
    notional: truncatedDecimal(parseFloat(balance.notional) * (Number.isFinite(kept) ? kept : 0))
  });
}

// A row with no accounts in the availability response keeps its balance, unless
// Coinbase has more positions than the page: its accounts may be on a page that
// was not read.
function withoutPendingSends(balances, availability) {
  const corrected = [];
  for (const balance of balances) {
    const accounts = availability.accountsByKey.get(balance.key);
    if (accounts === undefined && availability.hasMorePositions) {
      throw new Error("BALANCES_INDETERMINATE: " + AVAILABILITY_OPERATION +
        " — an asset is not in the first page of positions");
    }
    const row = accounts === undefined ? balance : withoutPendingSendsOnRow(balance, accounts);
    if (!isEmptyBalance(row)) corrected.push(row);
  }
  return corrected;
}

// Replays every op in `params.ops` (or the single legacy `params.op`) from the
// SAME already-loaded page and concatenates their balances. Replaying both
// CryptoQuery and CashQuery in one page load — instead of one navigation per
// op — is the core of the captcha-reduction change: a single warm page means a
// single Cloudflare handshake rather than back-to-back cold loads.
//
// This script assumes any Cloudflare challenge has ALREADY cleared: the native
// runner gates evaluation on challenge clearance (waitForChallengeClearance) so
// it survives Cloudflare's post-solve page reload. So here we just replay.
// Telemetry breadcrumb (no-op unless telemetry is installed + enabled) — the
// mobile twin of the extension's pushBreadcrumb.
function bc(phase, note) { if (window.__zhTelemetry) window.__zhTelemetry.breadcrumb(phase, note); }

async function run(params, queries) {
  const ops = (params && Array.isArray(params.ops) && params.ops.length)
    ? params.ops
    : (params && params.op ? [params.op] : []);
  if (ops.length === 0) throw new Error("BALANCES_INDETERMINATE: no ops — could not load a complete response");
  // Started before the replays so it overlaps them within the native budget.
  let availability = null;
  if (ops.some(function (op) { return queries && queries[op] && queries[op].field === "cryptoAssets"; })) {
    bc("availability", AVAILABILITY_OPERATION);
    availability = fetchAccountAvailability();
    availability.catch(function () {});
  }
  const parts = [];
  for (const op of ops) {
    const spec = queries && queries[op];
    if (!spec) throw new Error("BALANCES_INDETERMINATE: " + op + " — could not load a complete response");
    bc("replay", op);
    const replayed = await replay(spec);
    // The account display currency we requested for this op — applied to every
    // row so crypto and cash are labeled consistently (e.g. all USD).
    const displayCurrency = (spec.variables && (spec.variables.nativeCurrency || spec.variables.currencyString)) || null;
    const parsed = parseConnection(replayed.folded, spec.field, op, displayCurrency);
    if (parsed.status !== "complete") {
      throw new Error("BALANCES_INDETERMINATE: " + op + " — could not load a complete response");
    }
    parts.push({ field: spec.field, balances: parsed.balances });
  }

  const balances = [];
  for (const part of parts) {
    const rows = part.field === "cryptoAssets" && part.balances.length > 0
      ? withoutPendingSends(part.balances, await availability)
      : part.balances;
    for (const b of rows) balances.push(b);
  }
  return { balances: balances };
}

// Test bridge: expose pure logic to Node without breaking classic-script eval.
// In Node (vm shim) `module` is provided, so we publish exports and bail; the
// IIFE's return value is unused there.
if (typeof module !== "undefined" && module.exports) {
  module.exports = { foldMultipart, parseConnection, deepMerge, run, subtractDecimal };
  return null;
}

// WebView entry point: the IIFE evaluates to this Promise, which the native
// runner awaits. `params` IS interpolated into the evaluated source as a JS
// variable by the native runner (Android has no WebKit callAsyncJavaScript
// equivalent); the splice is safe only because the value is org.json-escaped
// before injection (JSONObject.toString()) — see buildPromiseWrapper /
// AUTH-3441 (CWE-94). The query catalogue is trusted, compile-time-constant code
// injected ahead of this file, so it rides on the window global.
return run((typeof params !== "undefined" && params) || {}, window.__zhCoinbaseQueries || {});
})();
