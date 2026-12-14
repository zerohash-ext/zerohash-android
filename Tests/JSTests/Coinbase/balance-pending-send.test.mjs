// Coinbase keeps a send in an asset's total until it settles, and for a while
// after it shows as completed, but drops it from the withdrawable account's
// available balance at once. `amount` has to exclude that gap, or consumers
// offer funds that are already on their way out.
//
// Staked and lent funds sit in accounts with `allowWithdrawals: false` and are
// reported through `totalStakedPercent`, so they must not be subtracted twice.
import assert from "node:assert";
import { test } from "node:test";
import {
  availabilityEdge, availabilityResponse, cryptoAccount, lent, loadBalance,
  oneCashRow, runBalance, wallet
} from "./balance-shim.mjs";

const { parseConnection, subtractDecimal } = loadBalance();

const withdrawable = (row) =>
  Number(row.amount) * (1 - Number(row.totalStakedPercent || 0) / 100);

const BTC = { symbol: "BTC", name: "Bitcoin", amount: "0.00051042", notional: "51.042" };

// ─── crypto ──────────────────────────────────────────────────────────────────

test("a pending crypto send is subtracted exactly and the notional scaled", async () => {
  const [btc] = await runBalance({
    crypto: [BTC],
    availability: availabilityResponse([
      availabilityEdge("BTC", [cryptoAccount("0.00051042", "0.00033865")])
    ])
  });
  assert.strictEqual(btc.amount, "0.00033865");
  assert.ok(Math.abs(Number(btc.notional) - 33.865) < 1e-6);
});

test("a staked account is left alone and Coinbase's percent passes through", async () => {
  const [eth] = await runBalance({
    crypto: [{ symbol: "ETH", name: "Ethereum", amount: "3", notional: "9000", staked: "0.5" }],
    availability: availabilityResponse([
      availabilityEdge("ETH", [
        cryptoAccount("2", "1"),
        cryptoAccount("1", "0", false)
      ])
    ])
  });
  assert.strictEqual(eth.amount, "2");
  assert.strictEqual(eth.totalStakedPercent, "50");
});

test("an asset whose whole balance is on its way out is dropped", async () => {
  const balances = await runBalance({
    crypto: [BTC],
    availability: availabilityResponse([
      availabilityEdge("BTC", [cryptoAccount("0.00051042", "0")])
    ])
  });
  assert.strictEqual(balances.length, 0);
});

test("a balance with nothing pending is returned untouched", async () => {
  const [btc] = await runBalance({
    crypto: [BTC],
    availability: availabilityResponse([
      availabilityEdge("BTC", [cryptoAccount("0.00051042", "0.00051042")])
    ])
  });
  assert.strictEqual(btc.amount, BTC.amount);
  assert.strictEqual(btc.notional, BTC.notional);
});

test("an asset missing from the availability response keeps its balance", async () => {
  const [btc] = await runBalance({ crypto: [BTC], availability: availabilityResponse([]) });
  assert.strictEqual(btc.amount, BTC.amount);
});

test("account values that are not plain decimals are ignored and leave a breadcrumb", async () => {
  const notes = [];
  const [btc] = await runBalance({
    crypto: [BTC],
    availability: availabilityResponse([
      availabilityEdge("BTC", [cryptoAccount("0.00051042", "abc"), cryptoAccount("1e-5", "0")])
    ]),
    telemetry: { breadcrumb: (phase, note) => notes.push(note) }
  });
  assert.strictEqual(btc.amount, BTC.amount);
  assert.ok(notes.includes("account balance is not a plain decimal, left uncorrected"));
});

test("an account with a missing balance value is ignored and leaves no breadcrumb", async () => {
  const notes = [];
  const [btc] = await runBalance({
    crypto: [BTC],
    availability: availabilityResponse([
      availabilityEdge("BTC", [{ allowWithdrawals: true, totalBalance: { value: "0.00051042" } }])
    ]),
    telemetry: { breadcrumb: (phase, note) => notes.push(note) }
  });
  assert.strictEqual(btc.amount, BTC.amount);
  assert.ok(!notes.some((note) => note.includes("left uncorrected")));
});

test("a negative available balance counts as nothing available, as on the cash path", async () => {
  const [btc] = await runBalance({
    crypto: [{ ...BTC, amount: "0.00061042" }],
    availability: availabilityResponse([
      availabilityEdge("BTC", [cryptoAccount("0.00051042", "-1"), cryptoAccount("0.0001", "0.0001")])
    ])
  });
  assert.strictEqual(btc.amount, "0.0001");
});

test("a row amount that is not a plain decimal is left uncorrected and leaves a breadcrumb", async () => {
  const notes = [];
  const [dust] = await runBalance({
    crypto: [{ ...BTC, amount: "5e-7" }],
    availability: availabilityResponse([
      availabilityEdge("BTC", [cryptoAccount("0.0000005", "0")])
    ]),
    telemetry: { breadcrumb: (phase, note) => notes.push(note) }
  });
  assert.strictEqual(dust.amount, "5e-7");
  assert.ok(notes.some((note) => note.includes("left uncorrected")));
});

test("a row amount that is not a plain decimal leaves no breadcrumb when nothing is pending", async () => {
  const notes = [];
  const [dust] = await runBalance({
    crypto: [{ ...BTC, amount: "5e-7" }],
    availability: availabilityResponse([
      availabilityEdge("BTC", [cryptoAccount("0.0000005", "0.0000005")])
    ]),
    telemetry: { breadcrumb: (phase, note) => notes.push(note) }
  });
  assert.strictEqual(dust.amount, "5e-7");
  assert.ok(!notes.some((note) => note.includes("left uncorrected")));
});

test("a row with no accounts is indeterminate when Coinbase has more positions than one page", async () => {
  await assert.rejects(
    runBalance({ crypto: [BTC], availability: availabilityResponse([], { hasNextPage: true }) }),
    /^Error: BALANCES_INDETERMINATE: SpotPositionsAvailabilityQuery — an asset is not in the first page of positions$/
  );
});

test("more positions than one page do not fail a read when every row has its accounts", async () => {
  const [btc] = await runBalance({
    crypto: [BTC],
    availability: availabilityResponse(
      [availabilityEdge("BTC", [cryptoAccount("0.00051042", "0.00033865")])],
      { hasNextPage: true }
    )
  });
  assert.strictEqual(btc.amount, "0.00033865");
});

test("a challenged replay is CHALLENGE_PRESENT, also when the availability query failed", async () => {
  await assert.rejects(
    runBalance({ crypto: [BTC], availability: availabilityResponse([]), availabilityStatus: 403, cryptoStatus: 403 }),
    /^Error: CHALLENGE_PRESENT$/
  );
});

// Returning the uncorrected total would offer funds that are already leaving,
// so a failed availability read has to fail the whole read, retryably.
test("a failed availability request is a retryable indeterminate error", async () => {
  const failures = [
    () => { throw new TypeError("Failed to fetch"); },
    { errors: [{ message: "boom" }], data: { viewer: { spotPositions: { edges: [] } } } },
    { data: { viewer: {} } }
  ];
  for (const availability of failures) {
    await assert.rejects(
      runBalance({ crypto: [BTC], availability }),
      /^Error: BALANCES_INDETERMINATE: SpotPositionsAvailabilityQuery/
    );
  }
});

// A 403 or 429 on our own query is not a Cloudflare challenge: reporting it as
// one would make the native runner lift the overlay and wait on a page with
// nothing to solve.
test("a refused availability request is indeterminate, not a challenge", async () => {
  for (const availabilityStatus of [403, 429]) {
    await assert.rejects(
      runBalance({ crypto: [BTC], availability: availabilityResponse([]), availabilityStatus }),
      /^Error: BALANCES_INDETERMINATE: SpotPositionsAvailabilityQuery/
    );
  }
});

// Two assets sharing a symbol cannot be told apart, so neither is corrected.
test("a symbol that appears twice in the availability response is left alone", async () => {
  const [btc] = await runBalance({
    crypto: [BTC],
    availability: availabilityResponse([
      availabilityEdge("BTC", [cryptoAccount("0.00051042", "0.00033865")]),
      availabilityEdge("BTC", [cryptoAccount("0.00051042", "0.00033865")])
    ])
  });
  assert.strictEqual(btc.amount, BTC.amount);
});

test("a row with nothing pending is not reformatted", async () => {
  const [eth] = await runBalance({
    crypto: [{ symbol: "ETH", name: "Ethereum", amount: "1.50", notional: "4500.123456789" }],
    availability: availabilityResponse([availabilityEdge("ETH", [cryptoAccount("1.50", "1.5")])])
  });
  assert.strictEqual(eth.amount, "1.50");
  assert.strictEqual(eth.notional, "4500.123456789");
});

test("the availability result is not needed when there is no crypto", async () => {
  const balances = await runBalance({
    cash: [{ symbol: "USDC", name: "USD Coin", amount: "10", notional: "10", accounts: [wallet("10")] }],
    availability: () => { throw new TypeError("Failed to fetch"); }
  });
  assert.strictEqual(balances.length, 1);
});

test("decimal subtraction is exact and clamps at zero", () => {
  assert.strictEqual(subtractDecimal("0.3", "0.1"), "0.2");
  assert.strictEqual(subtractDecimal("1", "0.00000001"), "0.99999999");
  assert.strictEqual(subtractDecimal("100", "40"), "60");
  assert.strictEqual(subtractDecimal("1", "2"), "0");
  assert.strictEqual(subtractDecimal("1000.5", "0.5"), "1000");
  assert.strictEqual(subtractDecimal("10", "9.99"), "0.01");
  assert.strictEqual(subtractDecimal("123456789012345678901234.000000000000000001", "0.000000000000000001"), "123456789012345678901234");
  assert.strictEqual(subtractDecimal("0.5", "0.50"), "0");
  assert.strictEqual(subtractDecimal("abc", "1"), "abc");
});

// ─── cash ────────────────────────────────────────────────────────────────────

test("a corrected cash amount does not lose a unit to float error", () => {
  for (const [available, expected] of [["29", "0.29"], ["57", "0.57"], ["115", "1.15"]]) {
    const row = oneCashRow(parseConnection, {
      symbol: "USDC", name: "USD Coin", amount: "2", notional: "2",
      accounts: [wallet("200", available)]
    });
    assert.strictEqual(row.amount, expected);
  }
});

test("a corrected cash amount below 1,000,000 is cut at 8 places", () => {
  const row = oneCashRow(parseConnection, {
    symbol: "USDC", name: "USD Coin", amount: "0.24691357998", notional: "2",
    accounts: [wallet("2", "1")]
  });
  assert.strictEqual(row.amount, "0.12345678");
});

test("a corrected cash amount below 0.000001 has no exponent", () => {
  const row = oneCashRow(parseConnection, {
    symbol: "USDC", name: "USD Coin", amount: "0.0000002", notional: "2",
    accounts: [wallet("2", "1")]
  });
  assert.strictEqual(row.amount, "0.0000001");
});

test("a negative available cash balance counts as nothing available", () => {
  const row = oneCashRow(parseConnection, {
    symbol: "USDC", name: "USD Coin", amount: "1000", notional: "1000",
    accounts: [wallet("1000", "-5")]
  });
  assert.strictEqual(row, undefined);
});

test("a pending cash send leaves only what the wallet can still send", () => {
  const row = oneCashRow(parseConnection, {
    symbol: "USDC", name: "USD Coin", amount: "1000", notional: "1000",
    accounts: [wallet("600", "200"), lent("400")]
  });
  assert.strictEqual(row.amount, "600");
  assert.strictEqual(row.notional, "600");
  assert.ok(Math.abs(withdrawable(row) - 200) < 1e-6);
});

test("a cash asset with its whole balance pending and nothing lent is dropped", () => {
  const row = oneCashRow(parseConnection, {
    symbol: "USDC", name: "USD Coin", amount: "1000", notional: "1000",
    accounts: [wallet("1000", "0")]
  });
  assert.strictEqual(row, undefined);
});

test("a cash account with no available figure is treated as nothing pending", () => {
  const row = oneCashRow(parseConnection, {
    symbol: "USDC", name: "USD Coin", amount: "1000", notional: "1000",
    accounts: [wallet("1000")]
  });
  assert.strictEqual(row.amount, "1000");
});
