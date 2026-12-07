# zerohash-android

[![Maven Central](https://img.shields.io/maven-central/v/com.zerohash/zerohash-android?label=Maven%20Central)](https://central.sonatype.com/artifact/com.zerohash/zerohash-android)

Kotlin SDK that embeds zerohash flows into a native Android app — **Fund**
(account funding / pay-to-settle), **Crypto Deposits** (deposit crypto, to a Zero
Hash wallet or your own address), **Crypto Withdrawals** (withdraw crypto to an
address chosen in-flow) and **Fund Withdrawals** (withdraw fiat to crypto).
It renders the zerohash mobile web app inside a hardened `WebView` and bridges
it to a typed Kotlin API.

|              |                               |
| ------------ | ----------------------------- |
| **Package**  | `com.zerohash.sdk`            |
| **Min SDK**  | Android API 21 (Android 5.0+) |
| **Language** | Kotlin 1.9+                   |
| **Build**    | Gradle 8.2+, JDK 17           |

## Installation

The SDK is published to Maven Central as `com.zerohash:zerohash-android`.

```kotlin
// settings.gradle.kts
dependencyResolutionManagement {
    repositories {
        mavenCentral()
    }
}

// app/build.gradle.kts
dependencies {
    implementation("com.zerohash:zerohash-android:1.9.0")
}
```

## Quick start — Fund

```kotlin
import com.zerohash.sdk.ZerohashSDK
import com.zerohash.sdk.ZerohashError
import com.zerohash.sdk.Environment
import com.zerohash.sdk.GenericEvent
import com.zerohash.sdk.Theme
import com.zerohash.sdk.fund.FundCallbacks
import com.zerohash.sdk.fund.FundCompletedEvent
import com.zerohash.sdk.fund.ZerohashFundSession

class MainActivity : AppCompatActivity() {

    private var fundSession: ZerohashFundSession? = null

    private fun openFund(jwt: String) {
        fundSession = ZerohashSDK.configureFund(
            jwt = jwt,                              // required
            environment = Environment.PRODUCTION,   // optional; or Environment.SANDBOX
            theme = Theme.SYSTEM,                    // optional (default)
            callbacks = object : FundCallbacks {
                override fun onClose() { fundSession = null }
                override fun onError(error: ZerohashError) { /* show error */ }
                override fun onEvent(event: GenericEvent) { /* analytics */ }
                override fun onLoaded() { /* WebView content is ready */ }
                override fun onCompleted(event: FundCompletedEvent) {
                    // event.transactionId, event.assetSymbol, event.amount,
                    // event.depositAddress, event.network, event.fundId,
                    // event.notionalAmount
                }
                override fun onFailed(event: FundCompletedEvent) {
                }
            }
        )
        fundSession?.present(this)
    }

    override fun onDestroy() {
        super.onDestroy()
        fundSession?.cancel()
    }
}
```

Only `jwt` and `callbacks` are required. `environment` defaults to `PRODUCTION`
(set it to `Environment.SANDBOX` to point at the test backend, see
[Environment](#environment) below), `theme` to `SYSTEM` (mapped to the web app's
`auto`).

## Environment

`Environment` selects which zerohash backend the flow runs against. Every
`configure*` factory takes it as an optional parameter.

| Value                              | Backend host                | Use for                 |
| ---------------------------------- | --------------------------- | ----------------------- |
| `Environment.PRODUCTION` (default) | `sdk-cdn.zerohash.com`      | Live partner traffic    |
| `Environment.SANDBOX`              | `sdk-cdn.cert.zerohash.com` | Integration and testing |

```kotlin
fundSession = ZerohashSDK.configureFund(
    jwt = jwt,
    environment = Environment.SANDBOX,
    callbacks = callbacks,
)
```

The JWT and the environment must match: a sandbox-minted JWT only works with
`Environment.SANDBOX`, and a production JWT only with `Environment.PRODUCTION`.

## Quick start — Crypto Deposits

Walks the end user through depositing a crypto asset, either from a connected
external account or by sending to an address the flow displays.

Where the deposit lands is decided by the **JWT**, not by this call. A
`deposit_details.to_address` claim routes it to that platform-owned address
(**external mode**, where the flow shows no Zero Hash address or QR code), and
its absence routes it to a zerohash internal wallet (**internal mode**).
`CryptoDepositsCompletedEvent` is the same either way.

```kotlin
import com.zerohash.sdk.GenericEvent
import com.zerohash.sdk.IntegrationsDepositEvent
import com.zerohash.sdk.ZerohashError
import com.zerohash.sdk.ZerohashSDK
import com.zerohash.sdk.cryptodeposits.CryptoDepositsCallbacks
import com.zerohash.sdk.cryptodeposits.CryptoDepositsCompletedEvent
import com.zerohash.sdk.cryptodeposits.ZerohashCryptoDepositsSession

class DepositActivity : AppCompatActivity() {

    private var session: ZerohashCryptoDepositsSession? = null

    private fun startDeposit(jwt: String) {
        session = ZerohashSDK.configureCryptoDeposits(
            jwt = jwt,
            environment = Environment.PRODUCTION,
            theme = Theme.SYSTEM,
            callbacks = object : CryptoDepositsCallbacks {
                override fun onClose() { /* the user closed the flow */ }

                override fun onError(error: ZerohashError) { /* SDK / request error */ }

                override fun onEvent(event: GenericEvent) { /* analytics */ }

                override fun onCompleted(event: CryptoDepositsCompletedEvent) {
                    // A deposit made through the flow's own screens.
                }

                override fun onFailed(event: CryptoDepositsCompletedEvent) {
                    // The deposit itself failed — not an SDK error.
                }

                override fun onDeposit(event: IntegrationsDepositEvent) {
                    // Funded from a connected account. A *status*, not an outcome:
                    // it can repeat, and this path never reaches onCompleted.
                }
            }
        )
        session?.present(this)
    }

    override fun onDestroy() {
        super.onDestroy()
        session?.cancel()
    }
}
```

**The two funding paths report on different callbacks** — the same split as Fund.
A deposit made through the flow's own screens reaches `onCompleted` or
`onFailed`; one funded from a connected external account reaches `onDeposit` and
never touches the other two. So if you only handle `onCompleted`, you will miss
every connected-account deposit.

## Quick start — Crypto Withdrawals

Same shape as Fund: configure a session, present it from an `Activity`, and
cancel it when the host is destroyed.

```kotlin
import com.zerohash.sdk.ZerohashSDK
import com.zerohash.sdk.ZerohashError
import com.zerohash.sdk.Environment
import com.zerohash.sdk.GenericEvent
import com.zerohash.sdk.Theme
import com.zerohash.sdk.cryptowithdrawals.CryptoWithdrawalsCallbacks
import com.zerohash.sdk.cryptowithdrawals.CryptoWithdrawalsCompletedEvent
import com.zerohash.sdk.cryptowithdrawals.ZerohashCryptoWithdrawalsSession

class MainActivity : AppCompatActivity() {

    private var withdrawalsSession: ZerohashCryptoWithdrawalsSession? = null

    private fun openCryptoWithdrawals(jwt: String) {
        withdrawalsSession = ZerohashSDK.configureCryptoWithdrawals(
            jwt = jwt,                              // required
            environment = Environment.PRODUCTION,   // optional; or Environment.SANDBOX
            theme = Theme.SYSTEM,                   // optional (default)
            callbacks = object : CryptoWithdrawalsCallbacks {
                override fun onClose() { withdrawalsSession = null }
                override fun onError(error: ZerohashError) { /* show error */ }
                override fun onEvent(event: GenericEvent) { /* analytics */ }
                override fun onLoaded() { /* WebView content is ready */ }
                override fun onCompleted(event: CryptoWithdrawalsCompletedEvent) {
                    // event.withdrawalRequestId, event.status,
                    // event.statusDetails, event.assetId, event.networkId,
                    // event.amount, event.rawData
                }
                override fun onFailed(event: CryptoWithdrawalsCompletedEvent) {
                }
            }
        )
        withdrawalsSession?.present(this)
    }

    override fun onDestroy() {
        super.onDestroy()
        withdrawalsSession?.cancel()
    }
}
```

The JWT must carry the permissions for the flow you present — each flow is minted
with a different permission set.

## Quick start — Fund Withdrawals

Withdraws to a **pre-linked** destination: the payout account is resolved from
the `external_account_id` claim in the JWT, so there is no destination picker in
the flow. Use `configureCryptoWithdrawals` instead when the user should choose
the address in-flow.

```kotlin
import com.zerohash.sdk.ZerohashSDK
import com.zerohash.sdk.ZerohashError
import com.zerohash.sdk.Environment
import com.zerohash.sdk.GenericEvent
import com.zerohash.sdk.Theme
import com.zerohash.sdk.fundwithdrawals.FundWithdrawalsCallbacks
import com.zerohash.sdk.fundwithdrawals.FundWithdrawalsCompletedEvent
import com.zerohash.sdk.fundwithdrawals.ZerohashFundWithdrawalsSession

class MainActivity : AppCompatActivity() {

    private var fundWithdrawalsSession: ZerohashFundWithdrawalsSession? = null

    private fun openFundWithdrawals(jwt: String) {
        fundWithdrawalsSession = ZerohashSDK.configureFundWithdrawals(
            jwt = jwt,                              // required; must carry external_account_id
            environment = Environment.PRODUCTION,   // optional; or Environment.SANDBOX
            theme = Theme.SYSTEM,                   // optional (default)
            callbacks = object : FundWithdrawalsCallbacks {
                override fun onClose() { fundWithdrawalsSession = null }
                override fun onError(error: ZerohashError) { /* show error */ }
                override fun onEvent(event: GenericEvent) { /* analytics */ }
                override fun onCompleted(event: FundWithdrawalsCompletedEvent) {
                    // event.externalAccountId, event.assetSymbol, event.amount,
                    // event.rawData
                }
            }
        )
        fundWithdrawalsSession?.present(this)
    }

    override fun onDestroy() {
        super.onDestroy()
        fundWithdrawalsSession?.cancel()
    }
}
```

Only `onClose`, `onError`, `onEvent` and `onCompleted` are required; `onLoaded`
has a no-op default, so override it only if you use it. See
[Callbacks](#callbacks) for the shared set.

There is **no `onFailed`** on this flow, unlike Fund and Crypto Withdrawals: the
web route does not emit a terminal failure message for it, so the callback could
never fire. Request and configuration errors arrive on `onError`.

## Callbacks

Names match the zerohash web SDK, so the same handler names apply whether you
integrate on web, Android or iOS — the flow is identified by the session you
configure, not by the callback name. All four flows share the core set;
`onDeposit` exists on Fund and Crypto Deposits, and `onFailed` on all but Fund
Withdrawals, matching the web SDK.

| Callback             | When it fires                                                                                                                                                    |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `onCompleted(event)` | The transaction succeeded. `event` is `FundCompletedEvent`, `CryptoDepositsCompletedEvent`, `CryptoWithdrawalsCompletedEvent` or `FundWithdrawalsCompletedEvent` |
| `onFailed(event)`    | **All but Fund Withdrawals.** The transaction reached a terminal **failed** state. Same event type as `onCompleted` — which callback fired tells you the outcome |
| `onError(error)`     | An SDK or request error (network, auth, validation, config)                                                                                                      |
| `onLoaded()`         | The flow's WebView content is ready (the web component mounted). Earlier than the web SDK's `onLoaded` — see the note below                                      |
| `onDeposit(event)`   | **Fund and Crypto Deposits.** Status of a deposit funded from a connected external account, as an `IntegrationsDepositEvent`. **Not terminal** — see below       |
| `onEvent(event)`     | Lifecycle/analytics events, with the original identifier on `event.type`                                                                                         |
| `onClose()`          | The user closed the flow, or `cancel()` was called                                                                                                               |

`onLoaded` fires when the WebView content is ready, which is **earlier** than the
web SDK's `onLoaded` (that one fires once the flow has booted and rendered). The
web layer's own ready signal is not currently forwarded over the bridge, so do not
treat this as "the user can see the flow" — dismissing a loading spinner here can
uncover a still-blank WebView.

Fund and Crypto Deposits each report a deposit two ways, depending on how the
money arrived — matching the web SDK exactly.

A **manual or Pay** deposit is terminal, and reaches `onCompleted`/`onFailed` with
all seven `FundCompletedEvent` fields (`transactionId`, `fundId`, `assetSymbol`,
`amount`, `depositAddress`, `network`, `notionalAmount`).

Crypto Deposits is the same shape, with `CryptoDepositsCompletedEvent`
(`depositId`, `assetSymbol`, `network`, `amount`) on its own screens.

A deposit funded from an **external source** (the "connect an account" path) reaches
`onDeposit` **only**, with an `IntegrationsDepositEvent`. One type serves both
flows because the payload is built by the shared web hook rather than by either
SDK. (`FundDepositEvent` is a typealias for it, kept so existing Fund code still
compiles.) That callback is a _status_, not an
outcome: it also fires while account matching is verifying, and can arrive more than
once for the same deposit. Read the outcome off `event.status` (`PROCESSED`,
`FAILED`, `PENDING`) or the derived `event.success` — true once the status is
`PROCESSED` **and** account matching is not holding the deposit back — and use
`event.accountMatchingStatus` / `event.accountMatchingReason` for a name-mismatch
failure — that reason is the only explanation available anywhere in the stack. Do
not treat the call itself as completion.

For a Fund deposit, `event.fundId` and `event.transactionId` are the same ids as
`FundCompletedEvent` and the Fund webhook (`fund_id`, `transaction_id`), so you
can match an external-source deposit to the webhook the same way as a manual one.
`fundId` arrives once the deposit is matched on-chain, and `transactionId` once it
is processed, so an event can carry the first without the second. Neither is set
for a Crypto Deposits session. `transactionId` is not always the chain hash: on
UTXO chains it carries the output index (`<hash>-<vout>`).

A failed transaction is a flow outcome, **not** an error. Implement both if you
need to cover every unsuccessful path. `onFailed`, `onLoaded` and `onDeposit` have no-op
defaults, so override them only if you use them.

The flows differ in how a failure reaches you. A failed **deposit** (Fund or
Crypto Deposits) invokes `onFailed` only. A failed **crypto withdrawal** invokes `onFailed` _and_
`onError`, for backwards compatibility with hosts written before `onFailed`
existed — `onError` was that flow's only failure signal. Build against `onFailed`
in both cases; if you implement both callbacks, guard against counting a failed
withdrawal twice. The compatibility `onError` is deprecated and will be removed in
a future major version.

**Fund Withdrawals** has no `onFailed` at all: the web route emits no terminal
failure message for it, so every unsuccessful path — request, configuration or
otherwise — arrives on `onError`.

## Session API

`ZerohashFundSession`, `ZerohashCryptoWithdrawalsSession` and
`ZerohashFundWithdrawalsSession` all expose the same lifecycle:

| Member                                          | Description                                                                                                           |
| ----------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `present(activity: Activity): ZerohashSession?` | Launches the flow's WebView activity; returns `null` if the JWT fails validation                                      |
| `cancel()`                                      | Closes the session if it is active                                                                                    |
| `isActive(): Boolean`                           | Whether the session is currently active                                                                               |
| `updateJwt(newJwt: String): Boolean`            | Gives the running flow a new JWT without relaunching it. Returns `false`, and changes nothing, if there is no active session or the JWT is invalid (the host also gets a `ZerohashError.ConfigurationError`). `true` means the token was accepted: it reaches the page once the flow's screen is showing (for example when sent right after `present`, or during rotation). The screen follows the new token's claims at once; requests already in flight keep the old token |
| `allowList: ZerohashAllowList`                  | Optional `configure*` param — hosts the WebView may navigate to / load from (defaults to `ZerohashAllowList.DEFAULT`) |
| `appRedirectUrl: String?`                    | Optional `configure*` param — link that brings the user back to your app from another app, such as a wallet. See [App redirect URL](#app-redirect-url) |

## App redirect URL

Some flows hand the user to another app and back. For example, when the user pays from a self-custody wallet (MetaMask, Phantom, Trust, and others), the SDK opens the wallet app over WalletConnect, and after the user approves, the wallet opens a return link. `appRedirectUrl` is the link that brings the user back to your app.

Without `appRedirectUrl`, the wallet opens a zerohash page in the browser that asks the user to go back to your app. With `appRedirectUrl`, the wallet opens your app directly, and the user continues the flow where they left it.

```kotlin
val session = ZerohashSDK.configureFund(
    jwt = jwt,
    callbacks = callbacks,
    appRedirectUrl = "https://yourapp.example/zerohash-redirect"
)
```

Declare the link on the SDK's `AppRedirectActivity` in your `AndroidManifest.xml`, not on one of your own activities:

```xml
<manifest xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:tools="http://schemas.android.com/tools">
    <application>
        <activity
            android:name="com.zerohash.sdk.ui.AppRedirectActivity"
            android:exported="true"
            tools:replace="android:exported">
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="yourapp.example" android:path="/zerohash-redirect" />
            </intent-filter>
        </activity>
    </application>
</manifest>
```

- The link must be an App Link (`https://`): keep `android:autoVerify="true"` on the intent filter and publish the `assetlinks.json` for that host, so Android opens your app for the link. A custom URL scheme (`yourapp://`) is refused, because some wallets block custom schemes inside their in-app browser and the user then stays on a zerohash page. `configure*` throws `IllegalArgumentException` for any link that is not `https`.
- `AppRedirectActivity` shows nothing. It brings the SDK back to the front and finishes, so the user continues the flow where they left it.
- Do not handle the link in one of your own activities. A `singleTask` activity, for example, clears the activities above it and closes the SDK.
- When a wallet deposit runs in the wallet's in-app browser, the zerohash page opens this link with `zh_wallet_return=sent&zh_tx=<transaction id>` in its query once the wallet broadcast the transfer. `AppRedirectActivity` hands that to the SDK, which then shows the processing screen right away instead of waiting for the deposit to be detected. Nothing to do on your side.

## Architecture

Each flow renders the zerohash mobile web app inside a hardened `WebView` and
communicates with it over a JavaScript↔Kotlin bridge. External-source OAuth
(where a flow needs to authenticate against a third-party provider) is handed
off to Chrome Custom Tabs rather than run inside the SDK's WebView.

## Versioning

The SDK reports its version (`BuildConfig.SDK_VERSION`) to zerohash. Some integrations are available only from a minimum SDK version.

- Release builds (JitPack and Maven Central) take the version from the git tag through `-PSDK_VERSION`.
- A build without `-PSDK_VERSION` uses the last release tag that `HEAD` can reach (`git describe`). It uses `0.0.0-SNAPSHOT` only when git has no release tag, for example in a shallow clone.
- A JitPack build of a commit or of a branch (for example `main-SNAPSHOT`) does not report a release version. The integrations that need a minimum version are not available for that build.

## Demo app

The repository includes a demo app with two product flavors. Each one is its own
Play Console app:

| Flavor | Play Console app | Package | For testers signing in with |
|---|---|---|---|
| `external` (the usual release) | zerohash Demo | `com.zerohash.externaldemo` | personal emails |
| `internal` | zerohash QA | `com.zerohash.mockapp` | zerohash emails |

Release builds reject internal environments (gating/dev), so they only reach
cert and production.

### Building a release for Google Play

If you use Claude Code, run `/build-android-release`. The skill in
`.claude/skills/build-android-release/` walks through every step below and
checks each one. To do it by hand:

1. **Start from the latest code.** `git checkout main && git pull --ff-only`
   (or the branch you are releasing).
2. **Set up the signing files.** Get the upload key from the **Zerohash Mock
   App Android Sign Secrets (Play Console)** item in 1Password. The
   [Mobile SDK's guide](https://seedcx.atlassian.net/wiki/spaces/PRD/pages/5029068810)
   (Cutting a build, step 3) shows how to decode the `.jks` and create
   `keystore.properties`. Do not use the **(Local Tests)** item. It has the debug
   key, and Play rejects a bundle signed with it. If you cannot see the item, ask
   the **frontend-squad** for access. You end with:
   - `keystore.properties` at the repo root, with `storeFile`, `storePassword`,
     `keyAlias` and `keyPassword`. It is git-ignored. Never commit it.
   - The upload keystore `zerohash-mockapp-upload.jks`, kept **outside the
     repo**, for example in `~/.android/`.

   Set `storeFile` to the absolute path of the `.jks` on your machine, for
   example `/Users/<you>/.android/zerohash-mockapp-upload.jks`. Don't use `~`,
   because Gradle doesn't expand it. A file copied from a teammate may still
   point at their home directory.
3. **Bump the version.** Raise `versionCode` in `app/build.gradle.kts`
   (`defaultConfig`) above the last build uploaded **to that specific Play
   Console app**. zerohash QA and zerohash Demo have separate version histories
   (Play Console → App bundle explorer). `versionName` can stay as-is unless you
   want testers to see a different label. Both flavors share these values.
4. **Build with JDK 17.** If your default JDK is another version, prefix the
   command with `JAVA_HOME=$(/usr/libexec/java_home -v 17)`.

   | Flavor | Command | Output |
   |---|---|---|
   | external | `./gradlew :app:bundleExternalRelease` | `app/build/outputs/bundle/externalRelease/app-external-release.aab` |
   | internal | `./gradlew :app:bundleInternalRelease` | `app/build/outputs/bundle/internalRelease/app-internal-release.aab` |

   Without `keystore.properties` the build still succeeds, but the AAB is
   unsigned and Play Console rejects it.
5. **Check the signature.** `jarsigner -verify <aab>` must print
   `jar verified`, and `keytool -printcert -jarfile <aab>` must show
   `CN=zerohash Mock App`. `./gradlew clean` deletes `build/`, so copy the AAB
   elsewhere if you want to keep it.
6. **Create the release in Play Console:**
   1. Open [Play Console](https://play.google.com/console) and select the app
      for your flavor (**zerohash Demo** or **zerohash QA**).
   2. In the left menu go to **Test and release**, then pick the track:
      **Testing → Internal testing** for testers, or **Production** for a public
      release.
   3. Click **Create new release**.
   4. Under **App bundles**, upload the AAB. Wait for the upload to finish. If
      Play shows an error (for example a version code that was already used, or
      a bundle signed with the wrong key), fix it and upload again.
   5. Check the **Release name**. Play fills it from the bundle's version
      (for example `4 (1.3)`); edit it if you want a different label.
   6. Add **Release notes** for the new version.
   7. Click **Next**, review the warnings and errors, then click **Save**.
   8. Click **Go to publishing overview** and **Send changes for review** (or
      **Start rollout** on the internal testing track).
   9. Wait for processing and review. There's no notification when it finishes,
      so check the track page. Once it is live, install the build and confirm the
      version in the bar at the bottom of the app.

The bar at the bottom of the app shows the installed version (for example
`v1.3 (4) · external release`).

Uploading is manual for now. The Google Play Developer Publishing API could
automate it, but that is not set up in this repo.

## License

Licensed under the zerohash Android Wrapper License — a proprietary license.
See [`LICENSE`](LICENSE) for the full terms. Questions: legal@zerohash.com.
