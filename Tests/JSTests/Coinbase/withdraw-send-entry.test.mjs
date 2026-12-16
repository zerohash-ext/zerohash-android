import assert from "node:assert";
import { test } from "node:test";
import { loadWithdraw, rehome, SEL } from "./withdraw-shim.mjs";

const PARAMS = { address: "0xabc", asset: "ETH", network: "ethereum", amount: "max" };

test("a device mismatch and a risk overview stop the send at once as a pending transfer", async () => {
  for (const present of [
    [SEL.STEP_DEVICE_MISMATCH],
    [SEL.STEP_RISK_OVERVIEW, SEL.RISK_START_CHALLENGE],
    [SEL.STEP_RISK_OVERVIEW, SEL.RISK_CANCEL_TRANSFER],
  ]) {
    const { internals } = loadWithdraw({ present });

    await assert.rejects(internals.enterSendFlow([]), /^Error: withdraw\/pending-transfer:/, present.join(" + "));
  }
});

test("the risk overview counts only with its start challenge or cancel button", async () => {
  const { internals } = loadWithdraw({ present: [SEL.STEP_RISK_OVERVIEW, SEL.STEP_WBL_HOLD] });

  await assert.rejects(internals.enterSendFlow([]), /^Error: withdraw\/funds-not-available:/);
});

test("a policy restriction stops the send at once with the requirement that the preflight read", async () => {
  const { internals } = loadWithdraw({ present: [SEL.POLICY_RESTRICTION] });

  await assert.rejects(
    internals.enterSendFlow(["COMPONENT_EXPERIENCE_TERMS_OF_SERVICE"]),
    /^Error: withdraw\/account-action-required: COMPONENT_EXPERIENCE_TERMS_OF_SERVICE$/
  );
  await assert.rejects(internals.enterSendFlow([]), /^Error: withdraw\/account-action-required: unknown$/);
});

const gateAnswering = (authorization, idvReason = null) => ({
  readAuthorization: async () => authorization,
  blockedReasonForAuthorization: async () => idvReason
});

test("start rejects a policy restriction as account_action_required for every preflight that is not IDV", async () => {
  const preflights = {
    "another requirement": gateAnswering({ status: "other-requirement", nextSteps: null, componentIds: ["COMPONENT_EXPERIENCE_TERMS_OF_SERVICE"] }),
    clear: gateAnswering({ status: "clear", nextSteps: null, componentIds: [] }),
    "no gate": undefined
  };

  for (const [label, gate] of Object.entries(preflights)) {
    const { window } = loadWithdraw({ present: [SEL.POLICY_RESTRICTION] });
    window.__zhCoinbaseIdv = gate;

    assert.deepStrictEqual(
      rehome(await window.__zhWithdraw.start(PARAMS)),
      { state: "rejected", reason: "account_action_required" },
      label
    );
  }
});

test("start still rejects an IDV preflight with its IDV reason before the send opens", async () => {
  const { window } = loadWithdraw({ present: [SEL.POLICY_RESTRICTION] });
  window.__zhCoinbaseIdv = gateAnswering({ status: "blocked-on-idv", nextSteps: [], componentIds: [] }, "id_verification_required");

  assert.deepStrictEqual(
    rehome(await window.__zhWithdraw.start(PARAMS)),
    { state: "rejected", reason: "id_verification_required" }
  );
});
