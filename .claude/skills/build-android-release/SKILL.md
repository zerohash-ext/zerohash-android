---
name: build-android-release
description: Check out the latest code (main by default, or a branch you pick) of zerohash-android and build a signed Play release AAB for the demo app (external com.zerohash.externaldemo or internal com.zerohash.mockapp), bump the version, and verify the signature. Use when the user wants to build, bundle, or release the Android demo app for Play Console.
user-invocable: true
argument-hint: "[branch] [external|internal]"
allowed-tools: Bash, Read, Edit, AskUserQuestion
---

# Build the Android demo app release (Play AAB)

Builds a signed AAB of the zerohash-android demo app, ready to upload by hand in
Play Console. This skill is the source of truth for the release build;
`CLAUDE.md` points here. If `README.md` says something this skill doesn't cover
(a new task name, path or step), tell the user before acting on it.

## 1. Ask what to build

Unless the arguments already answer them, ask in **one** `AskUserQuestion` call:

The repo is always this one (zerohash-android), so don't ask about it.

- **Branch**: latest `main` (Recommended, the default) or a specific branch
  (user types it via "Other").
- **Flavor**:
  - `external` (Recommended): zerohash Demo, `com.zerohash.externaldemo`. For
    testers signing in with **personal emails**.
  - `internal`: zerohash QA, `com.zerohash.mockapp`. For testers signing in
    with **zerohash emails**.

## 2. Check out the latest code

Run at the repo root:

```bash
git status --porcelain
git fetch origin --prune
```

- Untracked files (e.g. `.env.gating`, `app/src/debug/res/xml/network_security_config.xml`)
  are local test scaffolding — leave them alone; they don't block a checkout.
- If **tracked** files are modified, stop and ask: stash them, or abort. Never
  discard changes.
- Then: `git checkout <branch> && git pull --ff-only origin <branch>`.
  If `--ff-only` fails, stop and report — don't reset or rebase without asking.
- Report the commit you're building: `git log -1 --oneline`.

## 3. Preflight

- **Signing files.** Release builds need both. Never commit them, and never
  print passwords. The expected layout is:
  - `keystore.properties` at the repo root (`zerohash-android/keystore.properties`).
    It is git-ignored. It holds `storeFile`, `storePassword`, `keyAlias` and
    `keyPassword`.
  - `zerohash-mockapp-upload.jks`, the upload keystore, **outside the repo**,
    e.g. `~/.android/zerohash-mockapp-upload.jks`.
  - `storeFile` set to the **absolute** path of the `.jks`, e.g.
    `/Users/<you>/.android/zerohash-mockapp-upload.jks`. Don't use `~`, because
    Gradle doesn't expand it. A `keystore.properties` copied from a teammate
    often still points into their home directory, which is wrong too.

  Check them like this, reading only the `storeFile` line:
  ```bash
  [ -f keystore.properties ] && echo "properties: ok" || echo "properties: MISSING"
  grep '^storeFile=' keystore.properties
  [ -f "$(sed -n 's/^storeFile=//p' keystore.properties)" ] && echo "jks: ok" || echo "jks: MISSING at storeFile"
  ```
  If the layout is off, find the files with
  `mdfind -name zerohash-mockapp-upload.jks` and `mdfind -name keystore.properties`.
  Then propose the fix and get the user's OK before touching anything:
  - Move `keystore.properties` to the repo root.
  - Move the `.jks` to `~/.android/`; create the folder if needed. Move it, don't
    copy, so no keystore is left inside the repo.
  - Change only the `storeFile` line, to `$HOME/.android/zerohash-mockapp-upload.jks`
    written out as an absolute path.
  Afterwards, check that `git status --porcelain` shows neither file.

  Then check that the `.jks` is the upload key, not the debug key. This reads
  the passwords from `keystore.properties` and prints neither:
  ```bash
  keytool -J-Duser.language=en -list -v \
    -keystore "$(sed -n 's/^storeFile=//p' keystore.properties)" \
    -storepass "$(sed -n 's/^storePassword=//p' keystore.properties)" \
    -alias "$(sed -n 's/^keyAlias=//p' keystore.properties)" | grep -E '^(Alias name|Owner):'
  ```
  It must show `Alias name: zerohash-mockapp` and `Owner: CN=zerohash Mock App`.
  If it shows `zerohash-debug` or `CN=zerohash Mock App Debug`, the user has the
  debug key. Play rejects a bundle signed with it, so stop and tell them.

  **If either file is missing, stop before building and remind the user:** they
  get the upload key from the **Zerohash Mock App Android Sign Secrets (Play
  Console)** item in 1Password. The
  [Mobile SDK's guide](https://seedcx.atlassian.net/wiki/spaces/PRD/pages/5029068810)
  (Cutting a build, step 3) shows how to decode the `.jks` from that item and
  how to create `keystore.properties`. The **(Local Tests)** item has the debug
  key, which does not work for Play. If they cannot see the item, they ask the
  **frontend-squad** for access. Without the files the AAB is unsigned and Play
  rejects it.
- JDK 17 must be active (`java -version`). If the default is a different
  version, e.g. 21 (JetBrains Runtime), find a 17 with `/usr/libexec/java_home -V`
  and prefix the build with `JAVA_HOME=$(/usr/libexec/java_home -v 17)`. Use
  that JDK's `jarsigner` and `keytool` in step 6 too.
- Gradle PKIX/SSL failures on a managed Mac usually come from the Netskope TLS
  proxy. Have Gradle trust the macOS keychain; never commit a certificate.

## 4. Bump the version

Always bump before building — Play rejects an AAB whose `versionCode` was
already uploaded. This is usually for `com.zerohash.externaldemo`.

1. Read the current `versionCode` and `versionName` from `app/build.gradle.kts`
   (`defaultConfig`).
2. Ask the user both questions in one `AskUserQuestion` call:
   - **versionCode**: `<current + 1>` (Recommended) or a specific value, typed
     via "Other". It must be higher than the last upload **for that specific
     app**. zerohash QA and zerohash Demo have separate version histories in
     Play (Play Console → App bundle explorer).
   - **versionName**: keep `<current>` (Recommended), or change it (e.g.
     `<next minor>`) if testers should see a different label.
3. Edit `defaultConfig` in `app/build.gradle.kts`. Both flavors share these
   values. If the versionCode the user gives isn't greater than the current one,
   say so and ask again.
4. Show the change with `git diff app/build.gradle.kts`.
5. If Play Console later says "Version code N has already been used", someone
   uploaded a bundle that is not in the repo. Ask the user for the highest
   versionCode in App bundle explorer, set the next value, and build again.

## 5. Build

Build the signed bundle for the flavor being released:

| Flavor | App | Command | Output |
|---|---|---|---|
| external (usual) | zerohash Demo, `com.zerohash.externaldemo` | `./gradlew :app:bundleExternalRelease` | `app/build/outputs/bundle/externalRelease/app-external-release.aab` |
| internal | zerohash QA, `com.zerohash.mockapp` | `./gradlew :app:bundleInternalRelease` | `app/build/outputs/bundle/internalRelease/app-internal-release.aab` |

Never build without passing the signing check in step 3. If
`keystore.properties` is missing, Gradle still builds, but the AAB is
**unsigned** and Play Console rejects it. A successful build does not mean the
AAB is signed, so always run step 6.
The SDK comes from the local `:zerohashsdk` module (don't pass `-PuseJitpack=true`
unless the user asks).

## 6. Verify

```bash
jarsigner -verify <aab>                    # must print "jar verified"
keytool -printcert -jarfile <aab> | head   # must show CN=zerohash Mock App
```

If either check fails, the AAB is unsigned or wrongly signed — Play will reject it.
Report the failure output; don't hand over the file.

## 7. Hand off

Point the user at the build so they can take it to Play Console:

1. Print the **absolute** AAB path and its folder, e.g.
   `<repo>/app/build/outputs/bundle/externalRelease/app-external-release.aab`,
   with `ls -lh <aab>` to show the size and timestamp. That proves it's the build
   that just finished, not an old one.
2. Reveal it in Finder with `open -R <aab>`, so it's ready to drag into Play Console.
3. Summarize the build: branch and commit, flavor and applicationId,
   `versionName (versionCode)`, and the `jarsigner` / `keytool` results.
4. Remind the user of the manual upload steps, using the matching Play Console
   app (external → **zerohash Demo**, internal → **zerohash QA**): the app →
   Testing/Production → Create new release → upload the AAB → release notes →
   roll out. The click-by-click Play Console steps are in `README.md`
   ("Building a release for Google Play", step 6). In the installed app, the bar at the bottom shows
   `v<versionName> (<versionCode>) · <flavor> release`, which confirms the build.

The `build/` folder is git-ignored and `./gradlew clean` deletes it. If the user
wants to keep a copy, suggest copying the AAB somewhere outside the repo.

**Automating the upload (not set up yet).** The Google Play Developer Publishing
API can upload and roll out releases. Gradle Play Publisher (a Gradle plugin
that calls this API) adds tasks such as `publishExternalReleaseBundle`. It needs
a Play service-account JSON with release permissions. AT-957 (#85) prototyped
this, with GPP 3.9.1 and a `play-release.yml` workflow using secrets from the
`play-store` GitHub environment. Those parts were dropped before merge (see
`git log --all -- .github/workflows/play-release.yml`), so on `main` the upload
is still manual. If that changes, upload through the automation, after
confirming the track and release status with the user, because publishing to
Play is outward-facing.

Then ask whether to commit the version bump. If yes: create a branch off the
built branch (never commit to `main`), commit, push, open a PR, and follow the
user's own PR-review instructions if they have any. If no, leave the change
uncommitted and say so.
