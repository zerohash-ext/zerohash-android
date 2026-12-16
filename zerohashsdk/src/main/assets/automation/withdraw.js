// Coinbase withdraw — injected automation.
//
// Installs `window.__zhWithdraw = { start, continue, cancel }` (idempotent). The
// native side injects this file and then calls the relevant entry point; each
// returns a Promise of a WithdrawState-shaped object (or { cancelled } for
// cancel), awaited via callAsyncJavaScript on the SDK side.
(function () {
  if (window.__zhWithdraw) return; // idempotent across re-injection

  // ─── Selectors (Coinbase data-testids) ──────────────────────────────

  // Active step indicator.
  var STEP_ACTIVE = '[data-testid^="step-"][data-testid$="-active"]';

  // Send modal entry + recipient
  var TRANSACTIONS_TAB = 'button[data-testid="Transactions-Tab"]';
  // Advance mobile: Transactions tab → global-actions CTA → BottomDrawer transfer
  var RECIPIENT_INPUT = '[data-testid="recipient-search-input"]';

  // Conditional recipient-type chooser
  var STEP_SELECT_RECIPIENT_TYPE = '[data-testid="step-selectRecipientType-active"]';
  var SELF_CUSTODY_OPTION = '[data-testid="self-custody-option"]';
  var EXCHANGE_OPTION = '[data-testid="exchange-option"]';

  // Coin selection
  var COIN_LIST = '[data-testid^="send-asset-selector-cell-"][data-testid$="-cell-pressable"]';
  function coinDirect(ticker) {
    return '[data-testid="send-asset-selector-cell-' + String(ticker).toUpperCase() + '-cell-pressable"]';
  }
  var ASSET_SEARCH_INPUT = '[data-testid="search-input"]';

  // Network selection
  var NETWORK_ITEMS = '[data-testid$="-cell-pressable"][data-testid^="l2-list-item-"]:not([disabled])';
  var NETWORK_ITEMS_ANY = '[data-testid$="-cell-pressable"][data-testid^="l2-list-item-"]';
  function networkTestId(slug) {
    return '[data-testid="l2-list-item-' + String(slug).toLowerCase() + '-cell-pressable"]';
  }

  // Network-acceptance warning
  var NETWORK_WARNING_CONTINUE = '[data-testid="network-warning-step-understand"]';

  // Coinbase's Transitioner keeps the OUTGOING step mounted while it fades out,
  // re-stamped `-inactive`. isVisible (below) only checks offsetParent + a
  // non-zero rect — never opacity — so a fading node still reads as visible.
  // Anything inside one of these containers is STALE and must not drive the flow:
  // reading a just-acknowledged warning out of one is what produced
  // `withdraw/selection-phase-stalled: revisited networkWarning`.
  var STEP_INACTIVE = '[data-testid^="step-"][data-testid$="-inactive"]';

  // Destination tag / memo
  var STEP_DESTINATION_TAG = '[data-testid="step-destinationTagStep-active"]';
  var DESTINATION_TAG_INPUT = STEP_DESTINATION_TAG + ' input';
  var SKIP_DESTINATION_TAG = '[data-testid="skip-destination-tag"]';

  var STEP_RISK_VERIFICATION = '[data-testid="step-riskSelfServeStep-active"]';
  var RISK_START_CHALLENGE = '[data-testid="start-challenge-button"]';
  var RISK_STEP_IDV = '[data-testid="step-idVerification-active"]';
  var RISK_IDV_FAILED = '[data-testid="id-capture-reskinned-failure-view"]';
  // Transient intro frame, rendered before the buttons exist.
  var RISK_SCAM_INTRO = '[data-testid="scam-warning-intro"]';
  var RISK_CANCEL_TRANSFER = '[data-testid="risk-warning-v2-cancel-button"]';

  var STEP_PREVIOUS_TRANSFER = '[data-testid="step-previousTransfer-active"]';

  var STEP_DEVICE_MISMATCH = '[data-testid="step-deviceMismatch-active"]';
  var STEP_RISK_OVERVIEW = '[data-testid="step-overview-active"]';
  var POLICY_RESTRICTION = '[data-testid^="policy-restriction-enforcer"]';

  var STEP_WBL_HOLD = '[data-testid="step-wblHoldStep-active"]';

  // Terminal "Transfer canceled" screen
  var STEP_USER_CANCELLATION = '[data-testid="step-userCancellationSuccess-active"]';

  // Amount entry
  var CURRENCY_INPUT = '[data-testid="currency-input"]';
  var MAX_BUTTON = '[data-testid="max-button"]';
  var PREVIEW_SEND = '[data-testid="preview-send-button"]';
  var ASSET_BALANCE = '[data-testid="asset-balance-cell"]';
  var CURRENCY_SYMBOL = CURRENCY_INPUT + ' + span[class*="FlexibleCurrencyInput__StyledSymbol"]';
  var CURRENCY_TOGGLE_ICON = '[data-icon-name="arrowsVertical"]';

  // Travel rule (FATF) form
  var BENEFICIARY_NAME = '[data-testid="beneficiary-full-name"]';
  var COUNTRY_SELECT = '[data-testid="country-select"]';
  function countryOption(cc) { return '[data-testid="country-option-' + cc + '"]'; }
  var SUBMIT_BUTTON = '[data-testid="submit-button"]';
  // "I'm transferring to myself" checkbox. The real <input> is hidden behind a
  // styled wrapper; `own-account-checkbox-parent` is the hittable element.
  var OWN_ACCOUNT_CHECKBOX = '[data-testid="own-account-checkbox"]';
  var OWN_ACCOUNT_CHECKBOX_PARENT = '[data-testid="own-account-checkbox-parent"]';

  // Transfer details (purpose + relationship) form
  var TRANSFER_PURPOSE = '[data-testid="transfer-purpose-select"]';
  var TRANSFER_RELATIONSHIP = '[data-testid="relationship-with-beneficiary-select"]';
  var TRANSFER_SUBMIT = '[data-testid="transfer-details-step-submit-container"] button';
  var DROPDOWN_OPTION_SELECTORS = ['[role="option"]', '[role="menuitem"]', '[data-testid*="option"]'];

  // Preview + confirm
  var SEND_NOW = '[data-testid="send-now-button"]';
  var SEND_PREVIEW_FIAT = '[data-testid="send-preview-fiat-header"]';
  var SEND_PREVIEW_CRYPTO = '[data-testid="send-preview-crypto-header"]';
  var SEND_PREVIEW_RECIPIENT = '[data-testid="send-preview-recipient-container"]';
  var SEND_PREVIEW_NETWORK = '[data-testid="send-preview-network"]';
  var SEND_PREVIEW_TIME = '[data-testid="time-estimate"]';
  var SEND_PREVIEW_FEE = '[data-testid="send-preview-footer-network-fee-explainer"]';
  var AMOUNT_ERROR_MESSAGE = '[data-testid="error-message"]';

  // 2FA / loading / success
  var IDENTITY_ACCESS_WRAPPER = '[data-testid="identity-access-view-wrapper"]';
  var STATUS_LOADING = '[data-testid="status-animation-loading"]';
  var TWO_FACTOR_TOTP = '[data-testid="two-factor-button-TOTP"]';
  var TWO_FACTOR_SMS = '[data-testid="two-factor-button-SMS"]';
  var PASSKEY_PROMPT = '[data-testid="passkey-auth"], [data-testid="passkey-verify-button"]';
  var OTP_INPUT = "#one-time-code";
  var OTP_CONTAINER = '[data-testid="code-inputs-container"]';
  var SEND_SUCCESS = '[data-testid="send-success-content"]';
  var SUCCESS_HEADLINE = '[data-testid="send-success-content-headline"]';
  var STATUS_COMPLETE_BTN = '[data-testid="status-step-complete-button"]';
  var MODAL_OVERLAY = '[data-testid="modal-overlay"]';

  // Keep references so the scaffold's selector set isn't dead-code-eliminated and
  // is available to the driver functions ported in later steps.
  var SEL = {
    STEP_ACTIVE: STEP_ACTIVE,
    TRANSACTIONS_TAB: TRANSACTIONS_TAB,
    RECIPIENT_INPUT: RECIPIENT_INPUT,
    STEP_SELECT_RECIPIENT_TYPE: STEP_SELECT_RECIPIENT_TYPE,
    SELF_CUSTODY_OPTION: SELF_CUSTODY_OPTION,
    EXCHANGE_OPTION: EXCHANGE_OPTION,
    COIN_LIST: COIN_LIST,
    coinDirect: coinDirect,
    ASSET_SEARCH_INPUT: ASSET_SEARCH_INPUT,
    NETWORK_ITEMS: NETWORK_ITEMS,
    NETWORK_ITEMS_ANY: NETWORK_ITEMS_ANY,
    networkTestId: networkTestId,
    NETWORK_WARNING_CONTINUE: NETWORK_WARNING_CONTINUE,
    STEP_INACTIVE: STEP_INACTIVE,
    STEP_DESTINATION_TAG: STEP_DESTINATION_TAG,
    DESTINATION_TAG_INPUT: DESTINATION_TAG_INPUT,
    SKIP_DESTINATION_TAG: SKIP_DESTINATION_TAG,
    STEP_RISK_VERIFICATION: STEP_RISK_VERIFICATION,
    RISK_START_CHALLENGE: RISK_START_CHALLENGE,
    RISK_STEP_IDV: RISK_STEP_IDV,
    RISK_IDV_FAILED: RISK_IDV_FAILED,
    RISK_SCAM_INTRO: RISK_SCAM_INTRO,
    RISK_CANCEL_TRANSFER: RISK_CANCEL_TRANSFER,
    STEP_PREVIOUS_TRANSFER: STEP_PREVIOUS_TRANSFER,
    STEP_DEVICE_MISMATCH: STEP_DEVICE_MISMATCH,
    STEP_RISK_OVERVIEW: STEP_RISK_OVERVIEW,
    POLICY_RESTRICTION: POLICY_RESTRICTION,
    STEP_WBL_HOLD: STEP_WBL_HOLD,
    STEP_USER_CANCELLATION: STEP_USER_CANCELLATION,
    CURRENCY_INPUT: CURRENCY_INPUT,
    MAX_BUTTON: MAX_BUTTON,
    PREVIEW_SEND: PREVIEW_SEND,
    ASSET_BALANCE: ASSET_BALANCE,
    CURRENCY_SYMBOL: CURRENCY_SYMBOL,
    CURRENCY_TOGGLE_ICON: CURRENCY_TOGGLE_ICON,
    BENEFICIARY_NAME: BENEFICIARY_NAME,
    COUNTRY_SELECT: COUNTRY_SELECT,
    countryOption: countryOption,
    SUBMIT_BUTTON: SUBMIT_BUTTON,
    OWN_ACCOUNT_CHECKBOX: OWN_ACCOUNT_CHECKBOX,
    OWN_ACCOUNT_CHECKBOX_PARENT: OWN_ACCOUNT_CHECKBOX_PARENT,
    TRANSFER_PURPOSE: TRANSFER_PURPOSE,
    TRANSFER_RELATIONSHIP: TRANSFER_RELATIONSHIP,
    TRANSFER_SUBMIT: TRANSFER_SUBMIT,
    DROPDOWN_OPTION_SELECTORS: DROPDOWN_OPTION_SELECTORS,
    SEND_NOW: SEND_NOW,
    SEND_PREVIEW_FIAT: SEND_PREVIEW_FIAT,
    SEND_PREVIEW_CRYPTO: SEND_PREVIEW_CRYPTO,
    SEND_PREVIEW_RECIPIENT: SEND_PREVIEW_RECIPIENT,
    SEND_PREVIEW_NETWORK: SEND_PREVIEW_NETWORK,
    SEND_PREVIEW_TIME: SEND_PREVIEW_TIME,
    SEND_PREVIEW_FEE: SEND_PREVIEW_FEE,
    AMOUNT_ERROR_MESSAGE: AMOUNT_ERROR_MESSAGE,
    IDENTITY_ACCESS_WRAPPER: IDENTITY_ACCESS_WRAPPER,
    STATUS_LOADING: STATUS_LOADING,
    TWO_FACTOR_TOTP: TWO_FACTOR_TOTP,
    TWO_FACTOR_SMS: TWO_FACTOR_SMS,
    PASSKEY_PROMPT: PASSKEY_PROMPT,
    OTP_INPUT: OTP_INPUT,
    OTP_CONTAINER: OTP_CONTAINER,
    SEND_SUCCESS: SEND_SUCCESS,
    SUCCESS_HEADLINE: SUCCESS_HEADLINE,
    STATUS_COMPLETE_BTN: STATUS_COMPLETE_BTN,
    MODAL_OVERLAY: MODAL_OVERLAY
  };

  // ─── Withdraw-local DOM/input helpers ───────────────────────────────
  //
  // Build on the SDK's shared window.__zhDom (injected before this file). Kept
  // withdraw-local so the shared dom-helpers.js (used by deposit/balance) is
  // untouched; promote to shared later if another platform needs them.
  var D = window.__zhDom;

  // Telemetry breadcrumb (no-op unless telemetry is installed + enabled) — the
  // mobile twin of the extension's pushBreadcrumb → extension_handler_phase_reached.
  // Returns `phase` so a caller can record where it is: `phase = bc("...")`.
  function bc(phase, note) {
    if (window.__zhTelemetry) window.__zhTelemetry.breadcrumb(phase, note);
    return phase;
  }

  function isVisible(el) {
    if (!el) return false;
    if (el.offsetParent !== null) return true;
    var r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  // First VISIBLE element matching `sel`, or null.
  function queryVisible(sel) {
    var nodes = document.querySelectorAll(sel);
    for (var i = 0; i < nodes.length; i++) {
      if (isVisible(nodes[i])) return nodes[i];
    }
    return null;
  }

  // queryVisible scoped to LIVE content: same visibility test, but skips nodes
  // sitting inside a step container Coinbase already re-stamped `-inactive`.
  // isVisible can't tell a fading container from a live one (it never looks at
  // opacity), which is how a just-acknowledged warning got re-read as fresh.
  function queryVisibleLive(sel) {
    var nodes = document.querySelectorAll(sel);
    for (var i = 0; i < nodes.length; i++) {
      if (!isVisible(nodes[i])) continue;
      if (nodes[i].closest(SEL.STEP_INACTIVE)) continue;
      return nodes[i];
    }
    return null;
  }

  // ── primitives (AUTH-4657) ──
  // Every page action and wait goes through here, and only here calls
  // checkGuard(): once a Coinbase screen halts the send, the abandoned chain
  // throws at its next click, keystroke or wait. Outside this block never call
  // D.sleep, D.realisticClick, D.waitFor, D.setReactValue, .click() or
  // dispatchEvent directly (screen-primitives-source.test.mjs enforces it).
  var activeGuard = null; // the current send's guard; null without coinbase-screens.js

  function checkGuard() {
    if (activeGuard) activeGuard.check();
  }

  function sleep(ms) {
    checkGuard();
    return D.sleep(ms).then(function (v) { checkGuard(); return v; });
  }

  function humanDelay(ms) { return sleep(ms || 0); }

  // Poll until any selector matches a visible element; resolve the matched
  // SELECTOR STRING (so callers can branch on `which === SEL.X`), null on timeout.
  function waitForAny(selectors, timeoutMs) {
    timeoutMs = timeoutMs || 15000;
    var end = Date.now() + timeoutMs;
    return new Promise(function (resolve, reject) {
      (function poll() {
        try { checkGuard(); } catch (e) { return reject(e); }
        for (var i = 0; i < selectors.length; i++) {
          if (queryVisible(selectors[i])) return resolve(selectors[i]);
        }
        if (Date.now() >= end) return resolve(null);
        setTimeout(poll, 150);
      })();
    });
  }

  // Poll `fn` until it returns truthy; reject with `errMsg` on timeout.
  function pollUntil(fn, timeoutMs, errMsg) {
    timeoutMs = timeoutMs || 15000;
    var end = Date.now() + timeoutMs;
    return new Promise(function (resolve, reject) {
      (function poll() {
        try { checkGuard(); } catch (e) { return reject(e); }
        var v;
        try { v = fn(); } catch (e) { v = null; }
        if (v) return resolve(v);
        if (Date.now() >= end) return reject(new Error(errMsg || "pollUntil timed out"));
        setTimeout(poll, 150);
      })();
    });
  }

  // Resolve the element for `sel` or reject on timeout (delegates to __zhDom).
  function waitForElement(sel, timeoutMs) {
    checkGuard();
    return D.waitFor(sel, timeoutMs).then(function (el) { checkGuard(); return el; });
  }

  function humanClick(el) {
    try { checkGuard(); } catch (e) { return Promise.reject(e); }
    D.realisticClick(el);
    return sleep(50);
  }

  function plainClick(el) {
    checkGuard();
    el.click();
  }

  function setReactValue(input, value) {
    checkGuard();
    D.setReactValue(input, value);
  }

  function typeLikeHuman(input, text) {
    input.focus();
    setReactValue(input, String(text));
    return sleep(50);
  }

  function dispatchPaste(input, text) {
    checkGuard();
    try {
      var dt = new DataTransfer();
      dt.setData("text/plain", text);
      input.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    } catch (e) {}
  }
  // ── end primitives ──

  // Poll for a leaf element whose trimmed text exactly equals `text` (the
  // recipient dropdown renders the pasted address as an item).
  function waitForExactText(text, timeoutMs) {
    var want = String(text).trim();
    return pollUntil(function () {
      var all = document.querySelectorAll("*");
      for (var i = 0; i < all.length; i++) {
        if (all[i].children.length === 0 && (all[i].textContent || "").trim() === want) {
          return all[i];
        }
      }
      return null;
    }, timeoutMs, "withdraw/exact-text-not-found: " + text);
  }

  function isDisabled(el) {
    return !!(el && (el.disabled || el.getAttribute("aria-disabled") === "true"));
  }

  function getInnerText(el) {
    return el ? (el.innerText || el.textContent || "") : "";
  }


  // ─── Screen drivers ──────────────────────────────────────────────────

  // Coinbase emits a `loaded` wrapper around real steps during transitions;
  // walk in reverse so the innermost (deepest) real step wins over it.
  function readActiveStep() {
    var all = document.querySelectorAll(SEL.STEP_ACTIVE);
    for (var i = all.length - 1; i >= 0; i--) {
      var id = all[i].getAttribute("data-testid") || "";
      var m = id.match(/^step-(.+)-active$/);
      if (m && m[1] !== "loaded") return m[1];
    }
    if (all.length > 0) return "loaded";
    return null;
  }

  // Element families that identify a post-confirm screen.
  var TESTID_PRIORITY_RE = /^(?:step-|modal|two-factor|risk|scam|passkey|identity|status|code-inputs|one-time-code|send-success|send-preview|send-now|verify-access|start-challenge|policy-restriction|onboarding|no-crypto|error-message)/;

  // Diagnostic for a failed step (AUTH-4511). Never throws; runs from a catch.
  function failureContext(phase) {
    var parts = ["step=" + phase];
    try {
      parts.push("url=" + location.pathname);
      parts.push("activeStep=" + readActiveStep());
      parts.push("modal=" + !!queryVisible(SEL.MODAL_OVERLAY));
      var census = D.testidCensus(TESTID_PRIORITY_RE);
      parts.push("total=" + census.total);
      parts.push("unique=" + census.unique);
      parts.push("ids=" + census.list);
    } catch (e) {}
    return parts.join(" ");
  }

  // Primary entry. The session loads https://www.coinbase.com/send directly
  // (Coinbase.SEND_URL), which opens with the send flow already mounted — so the
  // normal path is just "wait for the recipient step", never a click-through.
  //
  // Entering at /send instead of /home is what keeps the dashboard's intermittent
  // promo banner out of the way: it could overlay the Send/Transfer controls and
  // stall openSendModal for its full budget on a page that looked idle.
  //
  // No click-through fallback: it would hide a /send that stopped mounting.
  async function enterSendFlow(blockingComponentIds) {
    await awaitRecipientOrPendingBlock(blockingComponentIds);
    bc("send-entry", "deep-link");
  }

  function pendingTransferError(details) {
    var e = new Error("withdraw/pending-transfer: a prior transfer needs verification before sending again");
    e.zhPendingTransfer = details;
    return e;
  }

  // The details were read by matching English label text, which never matched off
  // an English account. The reported shape is unchanged, with every value null.
  function readPendingTransfer() {
    return { amount: null, recipient: null, completeBefore: null };
  }

  function accountActionRequiredError(componentIds) {
    var requirement = "unknown";
    if (componentIds.length > 0) requirement = componentIds.join(",");
    var e = new Error("withdraw/account-action-required: " + requirement);
    e.zhAccountActionRequired = true;
    return e;
  }

  function fundsNotAvailableError() {
    var e = new Error("withdraw/funds-not-available: Coinbase is blocking sends (balance on temporary hold)");
    e.zhFundsNotAvailable = true;
    return e;
  }

  function isHoldModalPresent() {
    return !!queryVisible(SEL.STEP_WBL_HOLD);
  }

  function idvGate() {
    return window.__zhCoinbaseIdv || null;
  }

  async function readSendAuthorization() {
    var gate = idvGate();
    if (!gate) return null;
    return await gate.readAuthorization("sends");
  }

  async function idvBlockedReasonForSend(authorization) {
    var gate = idvGate();
    if (!gate || !authorization) return null;
    return await gate.blockedReasonForAuthorization("sends", authorization);
  }

  function blockingComponentIdsOf(authorization) {
    if (!authorization) return [];
    return authorization.componentIds;
  }

  async function idvBlockedReasonFromDom() {
    var gate = idvGate();
    if (!gate) return null;
    return await gate.blockedReasonFromVisibleDom();
  }

  function idvBlockedError(reason) {
    var e = new Error("withdraw/idv-blocked: " + reason);
    e.zhIdvBlocked = true;
    e.zhIdvReason = reason;
    return e;
  }

  // After the send trigger Coinbase normally shows the recipient field — unless a
  // prior transfer is still pending identity verification, in which case it shows
  // the blocking "Review pending transfer" screen instead. Race the two so we
  // recognize the block immediately rather than timing out on the missing
  // recipient input; on the block, throw with the prior transfer's details.
  function isRiskOverviewPresent() {
    if (!queryVisible(SEL.STEP_RISK_OVERVIEW)) return false;
    if (queryVisible(SEL.RISK_START_CHALLENGE)) return true;
    return !!queryVisible(SEL.RISK_CANCEL_TRANSFER);
  }

  function readBlockedSendEntry() {
    if (queryVisible(SEL.STEP_PREVIOUS_TRANSFER)) return "pending-transfer";
    if (queryVisible(SEL.STEP_DEVICE_MISMATCH)) return "device-mismatch";
    if (isRiskOverviewPresent()) return "risk-overview";
    if (queryVisible(SEL.POLICY_RESTRICTION)) return "policy-restriction";
    if (isHoldModalPresent()) return "funds-not-available";
    return null;
  }

  function blockedSendEntryError(entry, blockingComponentIds) {
    if (entry === "policy-restriction") {
      bc("send-entry", entry + ":" + blockingComponentIds.join(","));
      return accountActionRequiredError(blockingComponentIds);
    }
    bc("send-entry", entry);
    if (entry === "funds-not-available") return fundsNotAvailableError();
    return pendingTransferError(readPendingTransfer());
  }

  async function awaitRecipientOrPendingBlock(blockingComponentIds) {
    // Match the recipient by DOM PRESENCE (querySelector), mirroring the original
    // waitForElement wait — it can mount before our isVisible heuristic considers
    // it visible, so a visibility-gated race would spuriously time out. The block
    // screen is the active step when up, so detect it by visibility.
    var deadline = Date.now() + 15000;
    for (;;) {
      if (document.querySelector(SEL.RECIPIENT_INPUT)) return;
      var blockedEntry = readBlockedSendEntry();
      if (blockedEntry) throw blockedSendEntryError(blockedEntry, blockingComponentIds);
      if (Date.now() >= deadline) {
        var idvReason = await idvBlockedReasonFromDom();
        if (idvReason) throw idvBlockedError(idvReason);
        throw new Error("withdraw/recipient-not-found: " + SEL.RECIPIENT_INPUT);
      }
      await sleep(150);
    }
  }

  // Type the address and confirm it sticks. Typing before the modal hydrates lets
  // React clear the field, so retype on a fresh node until the value holds.
  async function typeRecipientAddress(input, address) {
    for (var attempt = 1; attempt <= 3; attempt++) {
      input.focus();
      await typeLikeHuman(input, address);
      await sleep(600); // let onChange + any post-hydration re-render settle
      var live = document.querySelector(SEL.RECIPIENT_INPUT) || input;
      if (String(live.value || "").trim().length > 0) return live;
      console.warn("[withdraw] enterRecipient: input cleared after typing (attempt " + attempt + "/3) — likely typed before hydration; retrying");
      input = live;
    }
    throw new Error("withdraw/recipient-input-cleared: the address kept clearing after it was typed (send modal not ready)");
  }

  // Find the clickable recipient cell for `address` (matched by data-testid, since
  // the visible text is truncated). Returns the pressable cell, or null.
  function findRecipientCell(address) {
    var want = String(address).trim().toLowerCase();
    var cells = document.querySelectorAll('[data-testid$="-cell-pressable"]');
    for (var i = 0; i < cells.length; i++) {
      var id = (cells[i].getAttribute("data-testid") || "").toLowerCase();
      if (isVisible(cells[i]) && id.indexOf(want) !== -1) return cells[i];
    }
    var nodes = document.querySelectorAll("*");
    for (var j = 0; j < nodes.length; j++) {
      if (nodes[j].children.length === 0 && (nodes[j].textContent || "").trim() === String(address).trim()) {
        return nodes[j].closest('button, [role="button"], [data-testid$="-cell-pressable"]') || nodes[j];
      }
    }
    return null;
  }

  async function enterRecipient(address) {
    var input = await waitForElement(SEL.RECIPIENT_INPUT, 15000);
    await sleep(300); // brief settle so we're not typing into a still-mounting field
    input = await typeRecipientAddress(input, address);

    // Clicking the suggestion cell advances off recipientEntry. Re-query the cell
    // before each click (a stale node swallows the press) and confirm we advanced.
    for (var attempt = 1; attempt <= 2; attempt++) {
      var cell = await pollUntil(function () { return findRecipientCell(address); }, 15000,
        "withdraw/recipient-suggestion-not-found: " + address);
      await humanClick(cell);
      var advanced = await pollUntil(function () {
        var step = readActiveStep();
        return (step && step !== "recipientEntry" && step !== "loaded") ? true : null;
      }, 5000).catch(function () { return null; });
      if (advanced) return;
      console.warn("[withdraw] enterRecipient: still on recipientEntry after click (attempt " + attempt + "/2); retrying");
    }
    // Don't hard-throw: runSelectionPhase's detectNextScreen surfaces a precise
    // no-next-screen diagnostic if we genuinely never advanced.
  }

  // The live acknowledge control for the network-acceptance warning, or null.
  // Resolved by testid alone: the button's visible label is localized, so matching
  // on text decides by the account's language rather than by the screen.
  function findNetworkWarningAck() {
    return queryVisibleLive(SEL.NETWORK_WARNING_CONTINUE);
  }

  // The screen a step container uniquely determines, if any. `l2SelectionStep`
  // maps to null: the acceptance warning shares that container, so it can't be
  // resolved until the content checks (amount anchor / ack button) have run.
  function screenForStep(step) {
    if (step === "assetSelection") return "coin";
    if (step === "destinationTagStep") return "destinationTag";
    if (step === "amountEntry") return "amount";
    return null;
  }

  // True once the warning is behind us: a later step is live, the amount screen's
  // own input is live, or the acknowledge control is gone. Content anchors come
  // first because readActiveStep returns ONE step by reverse document order — with
  // the fading l2 container and the incoming amountEntry both stamped `-active` it
  // can legitimately report the stale one.
  function pastNetworkWarning() {
    var step = readActiveStep();
    if (step && step !== "loaded" && step !== "l2SelectionStep") return true;
    if (queryVisibleLive(SEL.CURRENCY_INPUT)) return true;
    return findNetworkWarningAck() === null;
  }

  function settledPastWarning(timeoutMs) {
    return pollUntil(function () { return pastNetworkWarning() ? true : null; }, timeoutMs)
      .then(function () { return true; }, function () { return false; });
  }

  // How long dismissNetworkWarning hunts for the button, and how long it waits for
  // the warning to actually clear after clicking it.
  var WARNING_FIND_MS = 5000;
  var WARNING_CLEAR_MS = 3000;

  // Coinbase keeps the previous step container mounted during fade; `notStep`
  // skips the just-completed step so the race doesn't re-read what we left.
  async function detectNextScreen(opts) {
    opts = opts || {};
    var timeoutMs = opts.timeoutMs || 15000;
    var notStep = opts.notStep;
    var start = Date.now();
    var lastSeen = null;
    while (Date.now() - start < timeoutMs) {
      // Advance signals FIRST. The warning check used to lead, which let an
      // acknowledged warning still fading inside its container out-rank the screen
      // we had actually reached — the selection loop then saw `networkWarning`
      // twice and threw selection-phase-stalled.
      var step = readActiveStep();
      if (step && step !== "loaded" && step !== notStep) {
        lastSeen = step;
        var mapped = screenForStep(step);
        if (mapped) return mapped;
      }
      // Content anchor for amount entry — see pastNetworkWarning on why the step
      // id alone can't be trusted mid-transition.
      if (queryVisibleLive(SEL.CURRENCY_INPUT)) return "amount";
      // Content-identified interstitial: shares l2SelectionStep's id, so neither
      // the step name nor `notStep` can tell it apart.
      if (findNetworkWarningAck()) return "networkWarning";
      if (step === "l2SelectionStep" && step !== notStep) return "network";
      await sleep(150);
    }
    // Report whether an acknowledge button exists in the document at all: if one
    // does, nothing resolved because every match was stale — a different diagnosis
    // from "the screen never rendered".
    var staleAck = document.querySelector(SEL.NETWORK_WARNING_CONTINUE) !== null;
    throw new Error('withdraw/no-next-screen: last seen step "' + (lastSeen || "(none)") +
      '" (stale ack in DOM: ' + staleAck + ')');
  }

  // React may bind on pointerdown and the container can mount before its cells —
  // humanClick drives the full pointer sequence; retry once if it didn't advance.
  async function clickAndVerifyAdvance(el, label) {
    void label;
    await humanClick(el);
    var start = Date.now();
    while (Date.now() - start < 1500) {
      if (readActiveStep() !== "assetSelection") return;
      await sleep(150);
    }
    var again = document.querySelector('[data-testid="' + el.getAttribute("data-testid") + '"]');
    if (again) await humanClick(again);
  }

  // Tagged error for an address that can't receive the chosen asset — Coinbase
  // shows the asset disabled or NO sendable asset at all ("No compatible assets").
  // Terminal + user-actionable; start's catch converts it to a rejected/
  // address_unsupported state instead of clicking a disabled cell and timing out.
  function addressUnsupportedError() {
    var e = new Error("withdraw/address-unsupported: this asset can't be sent to the recipient address");
    e.zhAddressUnsupported = true;
    return e;
  }

  // True when the asset step is up but EVERY asset cell is disabled — the "No
  // compatible assets" state. Structural: one enabled cell means a still-loading
  // list, not an incompatible address.
  function isNoCompatibleAssets() {
    if (readActiveStep() !== "assetSelection") return false;
    var cells = Array.prototype.slice.call(document.querySelectorAll(SEL.COIN_LIST));
    return cells.length > 0 && cells.every(function (c) { return isDisabled(c); });
  }

  // How long the incompatible state must persist before we trust it — a loading
  // list can read as all-disabled for a moment.
  var INCOMPATIBLE_CONFIRM_POLLS = 6;

  async function selectCoin(ticker) {
    var directSelector = SEL.coinDirect(ticker);
    var start = Date.now();
    var incompatibleStreak = 0;
    while (Date.now() - start < 5000) {
      var direct = document.querySelector(directSelector);
      if (direct && !isDisabled(direct)) {
        await clickAndVerifyAdvance(direct, "selectCoin(" + ticker + ")");
        return;
      }
      // Incompatible with the recipient address: the requested asset's cell is
      // disabled, or nothing is sendable. Bail with a specific error once stable.
      var incompatible = (direct !== null && isDisabled(direct)) || isNoCompatibleAssets();
      incompatibleStreak = incompatible ? incompatibleStreak + 1 : 0;
      if (incompatibleStreak >= INCOMPATIBLE_CONFIRM_POLLS) throw addressUnsupportedError();
      await sleep(150);
    }
    // 5s without an enabled target cell. Surface incompatibility specifically,
    // else enumerate what's on screen for a useful not-found error.
    if (isNoCompatibleAssets()) throw addressUnsupportedError();

    var search = document.querySelector(SEL.ASSET_SEARCH_INPUT);
    if (search) {
      search.focus();
      setReactValue(search, String(ticker).toUpperCase());
      var filtered = await pollUntil(function () {
        var cell = document.querySelector(directSelector);
        return (cell && !isDisabled(cell)) ? cell : null;
      }, 3000).catch(function () { return null; });
      if (filtered) {
        await clickAndVerifyAdvance(filtered, "selectCoin(" + ticker + ") via search");
        return;
      }
      if (isNoCompatibleAssets()) throw addressUnsupportedError();
      var narrowed = document.querySelector(directSelector);
      if (narrowed && isDisabled(narrowed)) throw addressUnsupportedError();
    }

    var items = Array.prototype.slice.call(document.querySelectorAll(SEL.COIN_LIST));
    for (var i = 0; i < items.length; i++) {
      var testId = items[i].getAttribute("data-testid") || "";
      var t = testId.replace("send-asset-selector-cell-", "").replace("-cell-pressable", "").toUpperCase();
      if (t === ticker.toUpperCase()) {
        // Present but disabled for this address — a specific, user-actionable
        // rejection rather than a no-op click.
        if (isDisabled(items[i])) throw addressUnsupportedError();
        await clickAndVerifyAdvance(items[i], "selectCoin");
        return;
      }
    }
    var available = items.map(function (it) {
      var id = it.getAttribute("data-testid") || "";
      return id.replace("send-asset-selector-cell-", "").replace("-cell-pressable", "");
    }).join(", ");
    throw new Error("withdraw/coin-selection-required: " + ticker + " not in [" + (available || "(none detected)") + "]");
  }

  // Returns null when Coinbase skipped network selection (amount already visible).
  async function selectNetwork(network) {
    var which = await waitForAny([SEL.NETWORK_ITEMS, SEL.CURRENCY_INPUT], 15000);
    if (!which) throw new Error("Neither network list nor amount input appeared");
    if (which === SEL.CURRENCY_INPUT) return null;

    await humanDelay(400); // list finishes rendering fees
    var slug = network.toLowerCase();
    var direct = document.querySelector(SEL.networkTestId(slug));
    if (direct) {
      if (isDisabled(direct)) {
        throw new Error('withdraw/network-unsupported-for-address: "' + network +
          '" is shown as disabled — Coinbase does not support this network for the pasted address');
      }
      await humanClick(direct);
      return slug;
    }
    var all = Array.prototype.slice.call(document.querySelectorAll(SEL.NETWORK_ITEMS_ANY));
    var labels = all.map(function (el) {
      var testid = el.getAttribute("data-testid") || "";
      var name = testid.replace("l2-list-item-", "").replace("-cell-pressable", "");
      return isDisabled(el) ? (name + " (disabled)") : name;
    });
    throw new Error('withdraw/network-unavailable: "' + network + '" not in [' + (labels.join(", ") || "(none detected)") + ']');
  }

  // Network-acceptance warning ("Does your recipient accept <ASSET> on <NETWORK>?").
  // The host already chose this network in the payload, so confirm support and
  // advance. The "don't show again" checkbox is left untouched: it mutates an
  // ACCOUNT-WIDE loss-prevention preference (changing what the user sees on their
  // own manual sends), and it's scoped per asset+network anyway, so ticking it
  // wouldn't remove this path. Consequence: the warning recurs on every
  // ETH-on-Base withdrawal, so this path is hot and has to be reliable.
  async function dismissNetworkWarning(opts) {
    opts = opts || {};
    var findMs = opts.findMs || WARNING_FIND_MS;
    var clearMs = opts.clearMs || WARNING_CLEAR_MS;

    // Resolve through the live finder, not waitForElement: that one is a raw
    // querySelector with no visibility filter, so it can hand back a stale node
    // from a fading container and we'd click something inert.
    var ack = await pollUntil(function () {
      return findNetworkWarningAck();
    }, findMs).catch(function () { return null; });
    // Already gone — the flow advanced on its own. Idempotent by design.
    if (!ack) return;

    await humanClick(ack);
    if (await settledPastWarning(clearMs)) return;

    // Coinbase binds on pointerdown and re-renders mid-transition — re-query and
    // click once more, keyed on THIS control clearing rather than a step name.
    var again = findNetworkWarningAck();
    if (again) {
      console.warn("[withdraw] network warning still up after acknowledge; retrying");
      await humanClick(again);
      if (await settledPastWarning(clearMs)) return;
    }
    // Deliberately does not throw: the selection loop re-detects and re-attempts up
    // to its cap, so the phase keeps exactly one failure point (its own budget).
    console.warn("[withdraw] network warning not confirmed dismissed; letting the loop re-detect");
  }

  var RECIPIENT_TYPE_OPTION = {
    "self-custody": SEL.SELF_CUSTODY_OPTION,
    "exchange": SEL.EXCHANGE_OPTION
  };

  // Post-amount recipient-type chooser (some asset/network pairs). No-op when absent.
  async function selectRecipientTypeIfPresent(type) {
    // Race the chooser against the screens that replace it (Send now, travel rule,
    // transfer details). US accounts skip the chooser, so bail if one is already up.
    var which = await waitForAny(
      [SEL.STEP_SELECT_RECIPIENT_TYPE, SEL.SEND_NOW, SEL.BENEFICIARY_NAME, SEL.TRANSFER_PURPOSE],
      10000
    );
    if (which !== SEL.STEP_SELECT_RECIPIENT_TYPE) return;
    var selector = RECIPIENT_TYPE_OPTION[type];
    if (!selector) throw new Error("withdraw/recipient-type-option-not-found: " + type);
    // The step container mounts BEFORE its option buttons render, so a single
    // query races the mount — poll for the option, re-reading the step each time.
    var btn = await pollUntil(function () {
      var s = queryVisible(SEL.STEP_SELECT_RECIPIENT_TYPE);
      return s ? s.querySelector(selector) : null;
    }, 5000, "withdraw/recipient-type-option-not-found: " + type);
    await humanClick(btn);
  }

  // The self-transfer checkbox ("I'm transferring to myself"), matched by its own
  // testid — the page carries several checkboxes. Returns the <input> or null.
  function selfTransferCheckbox() {
    return document.querySelector(SEL.OWN_ACCOUNT_CHECKBOX);
  }

  function isChecked(box) {
    return !!(box && (box.checked || box.getAttribute("aria-checked") === "true"));
  }

  // The real <input> is hidden behind a styled wrapper, so click the hittable
  // parent (own-account-checkbox-parent), falling back to the input.
  function clickCheckbox(box) {
    var parent = queryVisible(SEL.OWN_ACCOUNT_CHECKBOX_PARENT);
    return humanClick(parent || box);
  }

  // Travel-rule (FATF) "Who are you sending to?" form. Returns "filled" or
  // "not_required" (never appeared).
  //
  // Self-transfer (opts.selfTransfer): tick Coinbase's "I'm transferring to
  // myself" checkbox instead of typing beneficiary details — it auto-fills the
  // beneficiary (name + BR CPF) from the account holder, sidestepping the CPF
  // field we can't populate. Only when the checkbox is present; else falls
  // through to manual entry (still throws if no beneficiary name was supplied).
  async function fillTravelRule(data, opts) {
    opts = opts || {};
    var which = await waitForAny([SEL.BENEFICIARY_NAME, SEL.SEND_NOW], 10000);
    if (which !== SEL.BENEFICIARY_NAME) return "not_required";

    if (opts.selfTransfer) {
      var box = selfTransferCheckbox();
      if (box) {
        // Tick it (idempotent). The click lands on the styled parent, so confirm
        // the input toggled and retry once before trusting it.
        if (!isChecked(box)) {
          await clickCheckbox(box);
          await pollUntil(function () { return isChecked(selfTransferCheckbox()) ? true : null; }, 1500)
            .catch(function () { return null; });
          if (!isChecked(selfTransferCheckbox())) await clickCheckbox(box);
        }
        // Coinbase validates async; wait for submit to enable before clicking.
        var submitSelf = await pollUntil(function () {
          var b = queryVisible(SEL.SUBMIT_BUTTON);
          return (b && !isDisabled(b)) ? b : null;
        }, 5000, "withdraw/travel-rule-self-submit-not-ready");
        await humanClick(submitSelf);
        await sleep(500);
        return "filled";
      }
      // Checkbox not found — fall through to manual entry (no regression).
    }

    if (!data || !data.name) throw new Error("withdraw/travel-rule-missing-data");

    var nameInput = await waitForElement(SEL.BENEFICIARY_NAME, 5000);
    nameInput.focus();
    setReactValue(nameInput, data.name);
    await sleep(200);

    // Variant A: country-select visible immediately. Variant B: it only appears
    // after clicking Continue.
    var countrySelect = queryVisible(SEL.COUNTRY_SELECT);
    if (!countrySelect) {
      var submit0 = queryVisible(SEL.SUBMIT_BUTTON);
      if (submit0) plainClick(submit0);
      try {
        countrySelect = await waitForElement(SEL.COUNTRY_SELECT, 10000);
      } catch (e) {
        return "filled"; // jurisdiction skipped the country step
      }
    }

    if (data.country) {
      plainClick(countrySelect);
      await sleep(400);
      try {
        var opt = await waitForElement(SEL.countryOption(data.country), 5000);
        plainClick(opt);
      } catch (e) { /* option missing — let a downstream error surface it */ }
    }

    var submit = await waitForElement(SEL.SUBMIT_BUTTON, 5000);
    plainClick(submit);
    await sleep(500);
    return "filled";
  }

  async function pickDropdownOption(buttonSelector, optionLabel) {
    var container = await waitForElement(buttonSelector, 5000);
    // The testid sits on a wrapper <div>; the real trigger is the listbox
    // <button> inside it. Clicking the wrapper does nothing — resolve the button.
    var button = container.querySelector('button[aria-haspopup="listbox"]')
      || container.querySelector('button, [role="button"]')
      || container;
    await humanClick(button); // cds dropdown ignores a plain .click() — needs pointer events
    await sleep(400);
    var deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      for (var i = 0; i < SEL.DROPDOWN_OPTION_SELECTORS.length; i++) {
        var opts = Array.prototype.slice.call(document.querySelectorAll(SEL.DROPDOWN_OPTION_SELECTORS[i]));
        for (var j = 0; j < opts.length; j++) {
          if (getInnerText(opts[j]).trim() === String(optionLabel).trim()) {
            await humanClick(opts[j]);
            await sleep(200);
            return;
          }
        }
      }
      await sleep(150);
    }
    throw new Error("withdraw/dropdown-option-not-found: " + optionLabel);
  }

  // Transfer-details form (shown on some regulated corridors): purpose +
  // relationship dropdowns. Returns "filled" / "not_required"; throws if it
  // appeared without data.
  async function fillTransferDetails(data) {
    var which = await waitForAny([SEL.TRANSFER_PURPOSE, SEL.SEND_NOW], 10000);
    if (which !== SEL.TRANSFER_PURPOSE) return "not_required";
    if (!data || !data.purpose) {
      throw new Error("withdraw/transfer-details-missing-data: purpose");
    }
    await pickDropdownOption(SEL.TRANSFER_PURPOSE, data.purpose);

    // Relationship is optional: some jurisdictions/variants omit it (or only
    // render it after a purpose is chosen). Fill it only when actually present.
    var rel = await waitForElement(SEL.TRANSFER_RELATIONSHIP, 2000).catch(function () { return null; });
    if (rel) {
      if (!data.relationship) throw new Error("withdraw/transfer-details-missing-data: relationship");
      await pickDropdownOption(SEL.TRANSFER_RELATIONSHIP, data.relationship);
    }

    var submit = await waitForElement(SEL.TRANSFER_SUBMIT, 5000);
    plainClick(submit);
    await sleep(500);
    return "filled";
  }

  // ── Currency-aware amount input ──

  function readCurrencySymbol(root) {
    var el = root.querySelector(SEL.CURRENCY_SYMBOL);
    return el ? (getInnerText(el) || null) : null;
  }
  function symbolMatchesRequest(symbol, requested, asset) {
    var isAsset = symbol.toUpperCase() === String(asset).toUpperCase();
    return requested === "asset" ? isAsset : !isAsset;
  }

  // The toggle within `root`, or null. Throws on 2+: the swap widget shares the icon.
  function findCurrencyToggle(root) {
    var icons = root.querySelectorAll(SEL.CURRENCY_TOGGLE_ICON);
    if (icons.length > 1) {
      throw new Error("withdraw/currency-toggle-ambiguous: expected 1 currency toggle in the amount step, found " + icons.length);
    }
    return icons.length === 1 ? icons[0].closest("button") : null;
  }

  // Toggle until the input's symbol matches `requested` mode (asset vs local
  // fiat). Throws if the mode is unreachable — prevents typing "10 USDC" worth
  // of value while the field is in a fiat mode.
  async function ensureCurrencyMode(root, requested, asset) {
    for (var attempt = 0; attempt < 3; attempt++) {
      var symbol = readCurrencySymbol(root);
      if (!symbol) throw new Error("Amount-entry step is missing the currency symbol");
      if (symbolMatchesRequest(symbol, requested, asset)) return symbol;
      var toggle = findCurrencyToggle(root);
      if (!toggle) {
        // Deliberately does NOT claim Coinbase offers only one currency. That was
        // the old wording, and it blamed Coinbase for our own selector missing.
        throw new Error('withdraw/currency-toggle-not-found: cannot switch the amount input from "' + symbol + '" to "' + requested + '" mode');
      }
      await humanClick(toggle);
      await sleep(400);
    }
    throw new Error('Could not switch Coinbase amount input to "' + requested + '" mode');
  }

  async function enterAmount(amount, coin) {
    var input = await waitForElement(SEL.CURRENCY_INPUT, 15000);
    if (amount === "max") {
      var maxBtn = await waitForElement(SEL.MAX_BUTTON, 5000);
      await humanClick(maxBtn);
    } else {
      // Must be the active step: document.body would bring the swap widget's icon in range.
      var stepEl = input.closest(SEL.STEP_ACTIVE);
      if (!stepEl) {
        throw new Error("withdraw/amount-step-not-found: the currency input is not inside an active step");
      }
      await ensureCurrencyMode(stepEl, amount.currency, coin);
      await typeLikeHuman(input, amount.value);
    }
    await humanDelay(300);
    var preview = queryVisible(SEL.PREVIEW_SEND);
    if (preview) await humanClick(preview);
    await rejectIfAmountInvalid();
  }

  // The rejection's bucket, or NULL when we cannot tell. English-only, and partial.
  function classifyAmountError(msg) {
    var lower = msg.toLowerCase();
    if (lower.indexOf("add at least") !== -1 || lower.indexOf("insufficient") !== -1 ||
        lower.indexOf("not enough") !== -1 || lower.indexOf("exceeds your balance") !== -1 ||
        lower.indexOf("more than your balance") !== -1) {
      return "withdraw/insufficient-funds";
    }
    if (lower.indexOf("minimum") !== -1) return "withdraw/below-minimum";
    return null;
  }

  // Stays amount-validation: an unmapped withdraw code becomes platform-ui-changed.
  var AMOUNT_REJECTED_UNKNOWN = "withdraw/amount-validation";

  function readAmountValidationError() {
    var errEl = queryVisible(SEL.AMOUNT_ERROR_MESSAGE);
    // Carried verbatim: the old English "View balance" strip matched no captured dump.
    var msg = (errEl ? getInnerText(errEl) : "").trim();
    var balanceEl = queryVisible(SEL.ASSET_BALANCE);
    var balance = balanceEl ? getInnerText(balanceEl).replace(/\s+/g, " ") : null;
    if (!msg) return AMOUNT_REJECTED_UNKNOWN + ": amount rejected (no error text surfaced)";
    var code = classifyAmountError(msg);
    var detail = code ? msg : "unclassified (locale-dependent phrasing): " + msg;
    var out = (code || AMOUNT_REJECTED_UNKNOWN) + ": " + detail;
    return balance ? (out + " (balance: " + balance + ")") : out;
  }

  // Coinbase validates the amount inline; a rejected value keeps the modal on
  // the amount screen. Surface the error promptly; return once it advances.
  async function rejectIfAmountInvalid() {
    var deadline = Date.now() + 2000;
    while (Date.now() < deadline) {
      if (queryVisible(SEL.SEND_NOW) || !queryVisible(SEL.CURRENCY_INPUT)) return;
      var err = queryVisible(SEL.AMOUNT_ERROR_MESSAGE);
      if (err && getInnerText(err)) throw new Error(readAmountValidationError());
      await sleep(150);
    }
  }

  function requireNetwork(payload) {
    if (!payload.network) {
      throw new Error("withdraw/network-required: Coinbase asked for a network but none was provided");
    }
    return payload.network;
  }

  // Waits for the step's primary to enable. Not pollUntil: it eats the ambiguity error.
  async function waitForStepPrimary(step, timeoutMs, errCode) {
    var end = Date.now() + (timeoutMs || 5000);
    for (;;) {
      var btn = D.stepPrimaryButton(step);
      if (btn && !isDisabled(btn)) return btn;
      if (Date.now() >= end) throw new Error(errCode);
      await sleep(150);
    }
  }

  async function fillDestinationTag(tag) {
    var input = await waitForElement(SEL.DESTINATION_TAG_INPUT, 5000);
    var step = await waitForElement(SEL.STEP_DESTINATION_TAG, 1000);
    input.focus();
    setReactValue(input, tag);
    await sleep(200); // let Coinbase's async tag-format validation settle
    // The confirm has no testid and no icon; data-variant is the only locale-invariant handle.
    var continueBtn = await waitForStepPrimary(
      step, 5000, "withdraw/destination-tag-continue-not-found"
    );
    await humanClick(continueBtn);
  }

  async function skipDestinationTag() {
    var skipBtn = await waitForElement(SEL.SKIP_DESTINATION_TAG, 5000);
    await humanClick(skipBtn);
  }

  // Wall-clock bound on the whole selection phase — defence in depth beyond the
  // per-screen caps below and detectNextScreen's own per-iteration timeout. Budget
  // math: 4 legitimate screens × (≤15s detect + handler) ≈ 90s worst case on a
  // genuinely slow page, so 120s never bites a real flow.
  var SELECTION_PHASE_BUDGET_MS = 120000;
  var SELECTION_DETECT_TIMEOUT_MS = 15000;

  // Re-detects tolerated per screen. The acceptance warning gets a few: Coinbase
  // can chain interstitials, and our own acknowledge can be re-read while the
  // container fades out. Re-clicking the acknowledge is idempotent and moves
  // no money — whereas re-running `network` or `coin` could pick a DIFFERENT
  // network or asset, so those stay single-shot and keep genuine stall detection.
  var SCREEN_ATTEMPT_CAP = { coin: 1, network: 1, networkWarning: 3, destinationTag: 1 };

  function tallyScreens(seen) {
    var parts = [];
    for (var k in seen) {
      if (Object.prototype.hasOwnProperty.call(seen, k)) parts.push(k + "×" + seen[k]);
    }
    return parts.join(", ") || "no screens";
  }

  // Walk Coinbase's selection screens (coin / network / destination-tag) until
  // amount entry. `opts.detect` / `opts.handlers` are test seams that default to
  // the real collaborators, so production always runs the real ones; `opts.budgetMs`
  // overrides the wall-clock budget (used to keep tests fast).
  async function runSelectionPhase(payload, opts) {
    opts = opts || {};
    var detect = opts.detect || detectNextScreen;
    var SELECTION = opts.handlers || {
      coin: { run: function () { return selectCoin(payload.asset); }, step: "assetSelection" },
      network: { run: function () { return selectNetwork(requireNetwork(payload)); }, step: "l2SelectionStep" },
      networkWarning: { run: function () { return dismissNetworkWarning(); }, step: "l2SelectionStep" },
      destinationTag: {
        run: function () {
          return payload.destinationTag
            ? fillDestinationTag(payload.destinationTag)
            : skipDestinationTag();
        },
        step: "destinationTagStep"
      }
    };
    var deadline = Date.now() + (opts.budgetMs || SELECTION_PHASE_BUDGET_MS);
    var prev;
    var seen = {};
    for (;;) {
      var remaining = deadline - Date.now();
      if (remaining <= 0) {
        throw new Error("withdraw/selection-phase-stalled: budget exhausted (" + tallyScreens(seen) + ")");
      }
      // Clamp the detect window to what's left of the budget so the phase can only
      // overrun by one handler's own internal timeout.
      var next = await detect({ notStep: prev, timeoutMs: Math.min(SELECTION_DETECT_TIMEOUT_MS, remaining) });
      if (next === "amount") return;

      var count = (seen[next] || 0) + 1;
      seen[next] = count;
      var cap = SCREEN_ATTEMPT_CAP[next];
      if (count > cap) {
        throw new Error("withdraw/selection-phase-stalled: revisited " + next + " " + count + "× (cap " + cap + ")");
      }

      var handler = SELECTION[next];
      await handler.run(payload);
      prev = handler.step;
    }
  }

  // ── Confirm + 2FA detection + result ──

  function readSendPreview() {
    function text(sel) { var el = queryVisible(sel); return el ? getInnerText(el) : null; }
    return {
      fiatAmount: text(SEL.SEND_PREVIEW_FIAT),
      cryptoAmount: text(SEL.SEND_PREVIEW_CRYPTO),
      recipient: text(SEL.SEND_PREVIEW_RECIPIENT),
      network: text(SEL.SEND_PREVIEW_NETWORK),
      timeEstimate: text(SEL.SEND_PREVIEW_TIME),
      fee: text(SEL.SEND_PREVIEW_FEE)
    };
  }

  // Some flows submit straight from amount/preview into a gate with no separate
  // "Send now" — so also watch the post-send screens and hand off if one appears.
  var POST_SEND_GATES = [
    SEL.IDENTITY_ACCESS_WRAPPER, SEL.OTP_CONTAINER, SEL.OTP_INPUT,
    SEL.TWO_FACTOR_TOTP, SEL.TWO_FACTOR_SMS, SEL.PASSKEY_PROMPT,
    SEL.STEP_RISK_VERIFICATION, SEL.SEND_SUCCESS, SEL.STATUS_COMPLETE_BTN
  ];

  function normalizeAddress(addr) {
    return String(addr || "").trim().toLowerCase().replace(/\s+/g, "");
  }

  // Best-effort check that the recipient on the confirm/preview screen is the
  // address the host authorized. The preview may show a contact name and/or a
  // TRUNCATED address ("Sandro … 9LFU…UGd2"), so assert only what we can and PASS
  // whenever nothing comparable is present — never block a send it can't verify,
  // only catch a positive contradiction. DOM-based, so it guards a wrong-row/
  // autofill send, NOT an active DOM attacker.
  function previewRecipientMatches(previewText, authorized) {
    var want = normalizeAddress(authorized);
    if (!want || !previewText) return true;
    if (normalizeAddress(previewText).indexOf(want) !== -1) return true; // full address shown
    // Truncated head…tail (ellipsis U+2026 or "..."). Match on the ORIGINAL text.
    var m = previewText.match(/([A-Za-z0-9]{3,})\s*(?:…|\.{2,})\s*([A-Za-z0-9]{3,})/);
    if (!m) return true; // no address-like token → nothing to assert
    var head = m[1].toLowerCase();
    var tail = m[2].toLowerCase();
    if (want.slice(-tail.length) !== tail) return false; // tail is the reliable suffix
    if (want.indexOf(head) === 0) return true;
    // Tolerate a contact name fused onto the head.
    for (var i = 1; i <= head.length - 3; i++) {
      if (want.indexOf(head.slice(i)) === 0) return true;
    }
    return false;
  }

  function recipientMismatchError() {
    return new Error("withdraw/recipient-mismatch: preview recipient does not match the authorized address");
  }

  async function confirmAndSend(authorizedAddress) {
    var which = await waitForAny([SEL.SEND_NOW, SEL.CURRENCY_INPUT].concat(POST_SEND_GATES), 15000);
    if (!which) throw new Error("Neither confirm screen nor amount screen appeared");
    if (which === SEL.CURRENCY_INPUT) throw new Error(readAmountValidationError());
    // Advanced past confirm into a 2FA/risk/success gate — read what we can; the
    // caller's detectAndHandle2fa handles the gate next. (No pre-click verify: the
    // send already advanced, so there's nothing left to prevent.)
    if (which !== SEL.SEND_NOW) {
      closeSendGuard("post-send-gate"); // already past confirm: the send may be in
      return readSendPreview();
    }

    var details = readSendPreview();
    // Verify the previewed recipient matches what the host authorized BEFORE
    // clicking Send now — refuse to authorize a send to a mismatched address.
    if (!previewRecipientMatches(details.recipient, authorizedAddress)) throw recipientMismatchError();
    await humanDelay(500); // let the preview settle / human "review"
    var sendBtn = await waitForElement(SEL.SEND_NOW, 5000);
    closeSendGuard("send-now"); // AUTH-4657: nothing is reported past this point
    await humanClick(sendBtn);
    return details;
  }

  // Settled sub-state only: the bare container mounts before its content.
  // RISK_SCAM_INTRO included — Coinbase blocks on that screen. Reported as
  // id-verification, which is the wrong copy; needs its own kind on the web.
  function riskIdVerificationSettled() {
    if (!queryVisible(SEL.STEP_RISK_VERIFICATION)) return false;
    return !!(queryVisible(SEL.RISK_START_CHALLENGE) ||
              queryVisible(SEL.RISK_STEP_IDV) ||
              queryVisible(SEL.RISK_IDV_FAILED) ||
              queryVisible(SEL.RISK_SCAM_INTRO));
  }

  // Sticky hold: the risk screen does NOT advance when the check clears elsewhere,
  // so once we've reported an ID/liveness hold we keep reporting it — a vanished
  // risk screen means we lost track of a held send, not that it succeeded.
  function sawIdVerification() { return !!moduleState().sawIdVerification; }
  function rememberIdVerification() { moduleState().sawIdVerification = true; }

  // The unambiguous "the send went through" markers: the success panel and its
  // headline. Weaker markers (the generic status "Done" button, or the modal
  // overlay merely being gone) must NOT overrule a known hold.
  function confirmedSuccess() {
    return !!(queryVisible(SEL.SEND_SUCCESS) || queryVisible(SEL.SUCCESS_HEADLINE));
  }

  function isOtpScreen() {
    // The twoFactorStep container mounts a beat BEFORE its code inputs paint. Treat
    // the active step itself as the OTP gate so the paint gap isn't misread: without
    // this, activeGate() returns null and past2fa() hits its "overlay not visible →
    // done" branch, so a send needing OTP is misreported as {kind:"none"}/submitted.
    if (readActiveStep() === "twoFactorStep") return true;
    return !!(queryVisible(SEL.OTP_INPUT) || queryVisible(SEL.OTP_CONTAINER) ||
              queryVisible(SEL.TWO_FACTOR_TOTP) || queryVisible(SEL.TWO_FACTOR_SMS));
  }

  function activeGate() {
    if (queryVisible(SEL.STEP_RISK_VERIFICATION)) return "id-verification";
    if (isOtpScreen()) return "otp";
    if (queryVisible(SEL.PASSKEY_PROMPT)) return "passkey";
    return null;
  }

  // SMS before TOTP, matching auth-choose-2fa-method.js in login.
  async function chooseOtpMethod() {
    var sms = queryVisible(SEL.TWO_FACTOR_SMS);
    if (sms) { await humanClick(sms); return true; }
    var totp = queryVisible(SEL.TWO_FACTOR_TOTP);
    if (totp) { await humanClick(totp); return true; }
    return false;
  }

  function wasTransferCanceled() {
    return !!queryVisible(SEL.STEP_USER_CANCELLATION);
  }

  // "past 2FA / send accepted": success content, Complete button, or the send
  // modal overlay gone — but NOT while a gate is up or after a cancellation.
  // Why the last past2fa() said "not done", for the diagnostic on the throw
  // below. Not a breadcrumb: past2fa runs on every poll tick, so one here would
  // push the rows that matter past the host's cap.
  var past2faBlockedBy = null;

  function past2fa() {
    if (wasTransferCanceled()) { past2faBlockedBy = "canceled"; return false; }
    var gate = activeGate();
    if (gate) { past2faBlockedBy = "gate:" + gate; return false; }
    // Once a hold was seen, declare "done" only on UNAMBIGUOUS success — the weak
    // markers below must not flip a held send to "submitted" (a wrong "submitted"
    // loses a send still pending verification; a wrong hold self-corrects).
    // The sticky-hold branch returns early, so breadcrumb the liveness-cleared
    // success here (the id-verification path has no past2fa:done otherwise).
    if (sawIdVerification()) {
      var cleared = confirmedSuccess();
      if (cleared) bc("past2fa:done", "idv-cleared");
      else past2faBlockedBy = "held-awaiting-confirmed-success";
      return cleared;
    }
    // Notes match the extension's past2fa (dom.ts) verbatim.
    if (queryVisible(SEL.SEND_SUCCESS)) { bc("past2fa:done", "send-success"); return true; }
    if (queryVisible(SEL.STATUS_COMPLETE_BTN)) { bc("past2fa:done", "complete-btn"); return true; }
    var overlay = document.querySelector(SEL.MODAL_OVERLAY);
    if (!overlay) { bc("past2fa:done", "overlay-absent"); return true; }
    if (!queryVisible(SEL.MODAL_OVERLAY)) { bc("past2fa:done", "overlay-hidden"); return true; }
    past2faBlockedBy = "modal-up-no-success-marker";
    return false;
  }

  // Race success vs the various 2FA UIs (30s). Returns a TwoFaOutcome:
  // { kind: "none" | "otp" | "passkey" | "processing" | "canceled" |
  //   "id-verification" (+ completeBefore) }.
  async function detectAndHandle2fa() {
    var ANY_UI = [
      SEL.SEND_SUCCESS, SEL.STATUS_COMPLETE_BTN, SEL.IDENTITY_ACCESS_WRAPPER,
      SEL.STATUS_LOADING, SEL.TWO_FACTOR_TOTP, SEL.TWO_FACTOR_SMS,
      SEL.PASSKEY_PROMPT, SEL.STEP_RISK_VERIFICATION, SEL.STEP_USER_CANCELLATION
    ];
    var which = await waitForAny(ANY_UI, 30000);
    // Which anchor won the race, or that none did. This 30s span emitted nothing.
    bc("2fa:race", which || "timeout-30s");
    if (wasTransferCanceled()) { bc("risk-gate:canceled"); return { kind: "canceled" }; }
    if (!which) {
      if (past2fa()) return { kind: "none" };
      // start()'s catch appends the page census; why past2fa declined is the one
      // thing it cannot reconstruct, so it rides here. Parens, not brackets.
      throw new Error("withdraw/unknown-failure: neither success nor 2FA UI appeared (past2fa=" +
        past2faBlockedBy + ")");
    }
    if (past2fa()) return { kind: "none" };
    if (riskIdVerificationSettled() || sawIdVerification()) {
      rememberIdVerification();
      return { kind: "id-verification", completeBefore: null };
    }
    bc("2fa:settle-wait");
    await sleep(1500); // let the modal settle before inspecting buttons
    bc("2fa:settled", readActiveStep() || "no-active-step");
    if (past2fa()) return { kind: "none" };
    if (riskIdVerificationSettled() || sawIdVerification()) {
      rememberIdVerification();
      return { kind: "id-verification", completeBefore: null };
    }
    if (await chooseOtpMethod()) return { kind: "otp" };
    if (queryVisible(SEL.PASSKEY_PROMPT)) return { kind: "passkey" };
    if (isOtpScreen()) return { kind: "otp" };
    // A fall-through, not an observation: an anchor matched but nothing below it
    // classified. This is where a drifted screen lands.
    bc("2fa:unclassified", "past2fa=" + past2faBlockedBy);
    return { kind: "processing" };
  }

  // ── Commit-send network interceptor (AUTH-3444) ──
  //
  // Android's shouldInterceptRequest exposes the request but not the response
  // body, so — like the browser extension — we capture the authoritative send
  // outcome in-page by patching fetch + XHR and reading Coinbase's
  // `useCommitSendMutation` GraphQL response. The captured body lives on `window`
  // (survives start→continue on the un-navigated modal page); readCommittedSend()
  // pulls referenceId / sendUuid from it, with the success headline as fallback.

  var COMMIT_SEND_OP = "useCommitSendMutation";

  // Strict host check — endsWith(".coinbase.com") so `notcoinbase.com.evil.tld`
  // can't slip through (mirrors the extension's isCoinbaseHost).
  function isCoinbaseHost(h) {
    if (!h) return false;
    if (h === "coinbase.com") return true;
    var suffix = ".coinbase.com";
    return h.length > suffix.length && h.lastIndexOf(suffix) === h.length - suffix.length;
  }

  function isGraphQLEndpoint(url) {
    try {
      var u = new URL(url, window.location.origin);
      return isCoinbaseHost(u.hostname) && u.pathname.indexOf("/graphql") !== -1;
    } catch (e) {
      return false;
    }
  }

  function operationNameFor(url, body) {
    try {
      var u = new URL(url, window.location.origin);
      var q = u.searchParams.get("operationName");
      if (q) return q;
    } catch (e) {}
    if (body) {
      try { return JSON.parse(body).operationName || null; } catch (e) {}
    }
    return null;
  }

  // Store the commit-send GraphQL body when we see it — matched by op name, or by
  // the response carrying `data.commitSend` (robust to persisted-query GETs where
  // the op name isn't on the request). Never throws.
  function maybeCaptureCommit(url, bodyStr, responseText) {
    if (!isGraphQLEndpoint(url)) return;
    try {
      var body = JSON.parse(responseText);
      var op = operationNameFor(url, bodyStr);
      var hasCommit = !!(body && body.data && body.data.commitSend);
      if (op === COMMIT_SEND_OP || hasCommit) window.__zhCommitSend = body;
    } catch (e) {}
  }

  // Patch fetch + XHR once (guarded on window so re-injection is a no-op).
  function installCommitInterceptor() {
    if (window.__zhCommitInterceptorInstalled) return;
    window.__zhCommitInterceptorInstalled = true;

    var origFetch = window.fetch;
    if (typeof origFetch === "function") {
      window.fetch = function (input, init) {
        var url = typeof input === "string" ? input : (input && input.url) || "";
        var bodyStr = init && typeof init.body === "string" ? init.body : null;
        var p = origFetch.apply(this, arguments);
        try {
          return p.then(function (resp) {
            try {
              if (isGraphQLEndpoint(url)) {
                resp.clone().text().then(function (text) {
                  maybeCaptureCommit(url, bodyStr, text);
                }).catch(function () {});
              }
            } catch (e) {}
            return resp;
          });
        } catch (e) {
          return p;
        }
      };
    }

    var XHR = XMLHttpRequest.prototype;
    var origOpen = XHR.open;
    var origSend = XHR.send;
    XHR.open = function (method, url) {
      this.__zhUrl = url;
      return origOpen.apply(this, arguments);
    };
    XHR.send = function (body) {
      var self = this;
      var bodyStr = typeof body === "string" ? body : null;
      try {
        this.addEventListener("load", function () {
          try { maybeCaptureCommit(self.__zhUrl || "", bodyStr, self.responseText); } catch (e) {}
        });
      } catch (e) {}
      return origSend.apply(this, arguments);
    };
  }

  // Evict a prior send's cached commit response — the modal page is reused, so a
  // stale body would otherwise surface the previous send's ids/status. Called at
  // the start of a new send; if this send's commit isn't captured, readCommittedSend
  // returns null and waitForResult falls back to the success headline.
  function forgetCommittedSend() {
    window.__zhCommitSend = null;
  }

  // Read the authoritative outcome from the intercepted useCommitSendMutation
  // response (the source of truth at submit time). Returns null when it wasn't
  // captured, so the caller falls back to the success headline. completeBefore is
  // always null here — a hold is decided server-side, after this flow.
  function readCommittedSend() {
    var body = window.__zhCommitSend;
    var commitSend = body && body.data && body.data.commitSend;
    if (!commitSend) return null;
    var send = commitSend.send;
    var status = (commitSend.__typename && commitSend.__typename !== "SendsCommitSendSuccess")
      ? "failed"
      : ((send && send.status) || "success");
    return {
      status: status,
      completeBefore: null,
      referenceId: (send && send.referenceId) || null,
      sendUuid: (send && send.uuid) || null
    };
  }

  // Determine the outcome once the success screen renders. Prefer the intercepted
  // commit response (authoritative status + the send's ids); fall back to
  // classifying the success headline only when that response isn't captured.
  async function waitForResult() {
    try {
      await waitForElement(SEL.SEND_SUCCESS + ", " + SEL.STATUS_COMPLETE_BTN, 60000);
    } catch (e) {
      bc("result:timeout");
      return { status: "timeout", completeBefore: null, referenceId: null, sendUuid: null };
    }
    var committed = readCommittedSend();
    if (committed) { bc("result:success", committed.status); return committed; }
    var headline = queryVisible(SEL.SUCCESS_HEADLINE);
    var t = headline ? getInnerText(headline).toLowerCase() : "";
    var failureKeywords = ["fail", "error", "cancel", "falh", "erro"];
    var failed = failureKeywords.some(function (kw) { return t.indexOf(kw) !== -1; });
    // Keep `t` local: the headline can embed the amount/recipient, so never return
    // or breadcrumb it. Report a bounded status instead.
    var status = failed ? "failed" : "success";
    bc("result:success", status);
    return { status: status, completeBefore: null, referenceId: null, sendUuid: null };
  }

  async function finalizeSubmitted(details) {
    var r = await waitForResult();
    return {
      state: "submitted",
      result: {
        status: r.status, completeBefore: r.completeBefore,
        referenceId: r.referenceId, sendUuid: r.sendUuid, details: details
      }
    };
  }

  function toState(outcome, details) {
    switch (outcome.kind) {
      case "canceled": return { state: "rejected", reason: "transfer_canceled" };
      case "otp": return { state: "awaiting-input", kind: "otp", details: details };
      // Passkey is NOT supported: WKWebView can't complete a third-party WebAuthn
      // ceremony and Coinbase offered no code alternative. Reject (terminal) so the
      // host can tell the user to enable SMS/authenticator 2FA.
      case "passkey": return { state: "rejected", reason: "passkey_unsupported" };
      case "id-verification":
        return { state: "awaiting-user-action", kind: "id-verification", details: details, completeBefore: outcome.completeBefore };
      case "processing": return { state: "processing", details: details };
      default: throw new Error("withdraw/unreachable-2fa-kind: " + outcome.kind);
    }
  }

  // ── OTP / poll (continue path) ──

  // Persisted across start→continue on window (the modal page isn't navigated,
  // so it survives; degrades to empty details if a reload ever wipes it).
  function moduleState() {
    if (!window.__zhWithdrawState) window.__zhWithdrawState = { details: null };
    return window.__zhWithdrawState;
  }

  // Newer Coinbase builds render one input per digit; older builds use a single
  // field. Distribute one digit per box when there are several, else set the
  // whole value (+ paste for variants that only split on paste).
  function fillOtpCode(firstInput, code) {
    var container = firstInput.closest(SEL.OTP_CONTAINER) || queryVisible(SEL.OTP_CONTAINER);
    var boxes = container ? Array.prototype.slice.call(container.querySelectorAll("input")) : [firstInput];
    if (boxes.length > 1) {
      // Split per-digit inputs (Coinbase's 6-box TOTP): the boxes are React-
      // controlled and IGNORE a per-box value setter, but they DO handle a paste of
      // the full code on the first box and auto-distribute it (verified on-device).
      // Don't also set per-box values — that fights the component's distribution.
      boxes[0].focus();
      dispatchPaste(boxes[0], code);
      return;
    }
    // Single-field variant: set the value and also paste (some variants only split
    // the value out on paste).
    firstInput.focus();
    setReactValue(firstInput, code);
    dispatchPaste(firstInput, code);
  }

  // Type the code. true = accepted (past2fa flipped or the code screen advanced);
  // false = Coinbase cleared the field (bad code). Throws on timeout (a hang).
  async function enterOtp(code) {
    await waitForAny([SEL.OTP_INPUT, SEL.OTP_CONTAINER, SEL.IDENTITY_ACCESS_WRAPPER,
                      SEL.TWO_FACTOR_SMS, SEL.TWO_FACTOR_TOTP], 15000);
    if (past2fa()) return true;
    // The earlier click runs with the page not presented, so don't rely on it.
    // Only re-click when the field is absent: doing it with the code screen up
    // navigates away from it.
    var choseMethod = false;
    if (!queryVisible(SEL.OTP_INPUT) && await chooseOtpMethod()) {
      choseMethod = true;
      await sleep(300);
    }
    var input;
    try {
      input = await waitForElement(SEL.OTP_INPUT, 15000);
    } catch (e) {
      // Chosen-but-no-field is a different failure from no-field-at-all.
      if (choseMethod) {
        throw new Error("withdraw/otp-field-missing-after-method-choice: " + SEL.OTP_INPUT);
      }
      throw e;
    }
    fillOtpCode(input, code);
    await sleep(300);
    var start = Date.now();
    while (Date.now() - start < 15000) {
      if (past2fa()) return true;
      if (Date.now() - start > 1500) { // give React ~1.5s before reading the field
        var current = document.querySelector(SEL.OTP_INPUT);
        if (current && current.value === "") return false; // rejected: field cleared
        if (!queryVisible(SEL.OTP_INPUT) && !queryVisible(SEL.OTP_CONTAINER)) return true; // advanced
      }
      await sleep(500);
    }
    throw new Error("withdraw/otp-timeout: Coinbase didn't accept or reject the code");
  }

  // Short poll for continue({kind:"poll"}).
  async function pollFor2faResolution() {
    var deadline = Date.now() + 10000;
    while (Date.now() < deadline) {
      if (wasTransferCanceled()) { bc("risk-gate:canceled"); return "canceled"; }
      if (past2fa()) return "submitted";
      if (riskIdVerificationSettled() || sawIdVerification()) return "id-verification";
      if (await chooseOtpMethod()) return "otp";
      if (isOtpScreen()) return "otp";
      if (queryVisible(SEL.PASSKEY_PROMPT)) return "passkey";
      await sleep(500);
    }
    // A known hold outranks a bare "processing": the risk screen may have vanished
    // without advancing, so keep the host polling the held check.
    if (sawIdVerification()) return "id-verification";
    return "processing";
  }

  // Clicks the risk step's cancel. false when absent is normal: the container mounts
  // before its content, and the IDV sub-states carry no cancel button.
  async function clickCancelTransfer() {
    var step = queryVisible(SEL.STEP_RISK_VERIFICATION);
    if (!step) return false;
    var btn = step.querySelector(SEL.RISK_CANCEL_TRANSFER);
    if (!btn) return false;
    await humanClick(btn);
    return true;
  }

  // ─── Entry points ───────────────────────────────────────────────────

  function emptyDetails() {
    return {
      fiatAmount: null, cryptoAmount: null, recipient: null,
      network: null, timeEstimate: null, fee: null
    };
  }

  function fundsNotAvailableRejection() {
    return { state: "rejected", reason: "funds_not_available" };
  }

  // AUTH-4657: a Coinbase screen (coinbase-screens.js) can replace any step
  // before Send now. What each screen means, per guard phase. Only `armed` is
  // mapped: after Send now nothing is reported, because funds may be moving.
  var SEND_SCREEN_RESULT = {
    armed: { unavailable: { state: "rejected", reason: "send_unavailable" } }
  };

  function screenGate() {
    return window.__zhCoinbaseScreens || null;
  }

  function postSendGateVisible() {
    return POST_SEND_GATES.some(function (sel) { return queryVisible(sel); });
  }

  // A fresh guard per start(); without the registry nothing is watched.
  function openSendGuard() {
    var gate = screenGate();
    activeGuard = gate
      ? gate.guard("send", { ids: Object.keys(SEND_SCREEN_RESULT.armed), submittedWhen: postSendGateVisible })
      : null;
    if (activeGuard) activeGuard.arm();
  }

  function closeSendGuard(reason) {
    if (activeGuard) activeGuard.close(reason);
  }

  function runPreSubmit(chain) {
    return activeGuard ? activeGuard.run(chain) : chain;
  }

  function sendScreenResult(id) {
    var r = id && SEND_SCREEN_RESULT.armed[id];
    return r ? JSON.parse(JSON.stringify(r)) : null;
  }

  async function continueInner(payload) {
    var details = moduleState().details || emptyDetails();
    if (!payload || typeof payload !== "object" || !("kind" in payload)) {
      throw new Error("withdraw/invalid-payload: kind");
    }

    if (payload.kind === "otp") {
      if (!payload.code || !/^\d{6}$/.test(payload.code)) {
        throw new Error("withdraw/invalid-payload: code (expected 6 digits)");
      }
      bc("continue:otp");
      var accepted = await enterOtp(payload.code);
      if (!accepted) return { state: "rejected", reason: "otp_rejected" }; // retriable
      var outcome = await detectAndHandle2fa();
      bc("2fa-outcome", outcome.kind);
      if (outcome.kind === "none") return await finalizeSubmitted(details);
      return toState(outcome, details);
    }

    if (payload.kind === "poll") {
      bc("continue:poll");
      if (wasTransferCanceled()) { bc("risk-gate:canceled"); return { state: "rejected", reason: "transfer_canceled" }; }
      if (past2fa()) return await finalizeSubmitted(details);
      var next = await pollFor2faResolution();
      bc("poll-outcome", next);
      if (next === "canceled") return { state: "rejected", reason: "transfer_canceled" };
      if (next === "submitted") return await finalizeSubmitted(details);
      if (next === "processing") return { state: "processing", details: details };
      if (next === "otp") return { state: "awaiting-input", kind: "otp", details: details };
      if (next === "passkey") return { state: "rejected", reason: "passkey_unsupported" }; // passkey not supported (see toState)
      rememberIdVerification();
      return { state: "awaiting-user-action", kind: "id-verification", details: details, completeBefore: null };
    }

    throw new Error("withdraw/invalid-payload: unknown kind");
  }

  window.__zhWithdraw = {
    // Drive Send → forms → preview → "Send now", then detect & return the 2FA state.
    start: async function (params) {
      // Current phase, for the catch's diagnostic.
      var phase = "open-send-modal";
      try {
        var sendAuthorization = await readSendAuthorization();
        var idvReason = await idvBlockedReasonForSend(sendAuthorization);
        if (idvReason) throw idvBlockedError(idvReason);
        // Capture this send's commit response; drop any prior send's first.
        installCommitInterceptor();
        forgetCommittedSend();
        openSendGuard();
        var details = await runPreSubmit((async function () {
          phase = bc("open-send-modal");
          await enterSendFlow(blockingComponentIdsOf(sendAuthorization));
          phase = bc("enter-recipient");
          await enterRecipient(params.address);
          await runSelectionPhase(params);
          phase = bc("enter-amount");
          await enterAmount(params.amount, params.asset);
          await selectRecipientTypeIfPresent(params.recipientType || "self-custody");
          // Self-transfer: the webapp sends transferDetails.purpose "Transfer to my
          // own account". Signal it so fillTravelRule ticks the "I'm transferring to
          // myself" checkbox (auto-fills beneficiary + BR CPF) instead of typing.
          var isSelfTransfer = !!(params.transferDetails &&
            params.transferDetails.purpose === "Transfer to my own account");
          await fillTravelRule(params.travelRule, { selfTransfer: isSelfTransfer });
          await fillTransferDetails(params.transferDetails);
          phase = bc("confirm-send");
          return await confirmAndSend(params.address);
        })());
        moduleState().details = details; // persist for continue()
        phase = bc("detect-2fa");
        var outcome = await detectAndHandle2fa();
        bc("2fa-outcome", outcome.kind);
        if (outcome.kind === "none") return await finalizeSubmitted(details);
        return toState(outcome, details);
      } catch (e) {
        var shown = sendScreenResult(e && (e.zhScreen || e.zhHalted));
        if (shown) return shown;
        // A prior transfer pending verification blocks this send — terminal, but
        // surface its details (not a generic error) so the host can tell the user
        // what to resolve at coinbase.com.
        if (e && e.zhPendingTransfer) {
          return { state: "rejected", reason: "pending_transfer", pendingTransfer: e.zhPendingTransfer };
        }
        // The recipient address can't receive the chosen asset ("No compatible
        // assets" / disabled cell) — terminal + user-actionable, so surface a
        // specific rejection instead of the generic coin/no-next-screen error.
        if (e && e.zhAddressUnsupported) {
          return { state: "rejected", reason: "address_unsupported" };
        }
        if (e && e.zhIdvBlocked) {
          return { state: "rejected", reason: e.zhIdvReason };
        }
        if (e && e.zhAccountActionRequired) {
          return { state: "rejected", reason: "account_action_required" };
        }
        if (e && e.zhFundsNotAvailable) {
          return fundsNotAvailableRejection();
        }
        if (isHoldModalPresent()) {
          return fundsNotAvailableRejection();
        }
        var late = sendScreenResult(activeGuard ? await activeGuard.afterFailure(600) : null);
        if (late) return late;
        // Unclassified failure. The `start-failed [ctx]:` wrapper is parsed
        // downstream, so keep the shape.
        var ctx = failureContext(phase);
        bc("start-failed", ctx);
        if (e instanceof Error) {
          e.message = "withdraw/start-failed [" + ctx + "]: " + e.message;
        }
        throw e;
      }
    },
    // OTP/poll follow-up on the SAME live session.
    continue: async function (payload) {
      try {
        return await continueInner(payload);
      } catch (e) {
        if (isHoldModalPresent()) {
          return fundsNotAvailableRejection();
        }
        throw e;
      }
    },
    // Click Coinbase's "Cancel transfer"; reports whether it was found and clicked.
    cancel: async function () {
      return { cancelled: await clickCancelTransfer() };
    },
    // Test seam.
    __internals: {
      SEL: SEL,
      guard: function () { return activeGuard; },
      humanClick: humanClick,
      plainClick: plainClick,
      readActiveStep: readActiveStep,
      failureContext: failureContext,
      enterSendFlow: enterSendFlow
    }
  };
})();
