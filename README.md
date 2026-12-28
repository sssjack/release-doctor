# ReleaseDoctor

**Catch a broken Electron update before you upload it.**

English · [简体中文](README.zh.md) · [日本語](README.ja.md)

[Website / workbench](https://sssjack.github.io/release-doctor/) · [Downloads](https://github.com/sssjack/release-doctor/releases)

A release folder can look right even when the updater cannot use it. A ZIP rebuilt after `latest-mac.yml` was generated can keep its name **and size** while its checksum changes. ReleaseDoctor compares the plan, the updater feed, and the actual staged bytes. Use the browser for a visual check or the CLI to stop a publish job.

![The ReleaseDoctor workbench showing a failing sample with actionable findings](https://sssjack.github.io/release-doctor/readme-images/site-workbench.png)

[Open the original image on the website](https://sssjack.github.io/release-doctor/readme-images/site-workbench.png)

[Desktop overview](docs/assets/site-desktop.png) · [Mobile view](docs/assets/site-mobile.png) · [Try the CLI example](#reproduce-a-failure)

## Check a release in your browser

1. Open the workbench. Click **Broken sample** to inspect a synthetic failure or **Passing sample** to see a clean run. Both exercise the validator; no account or release files are needed for the demo.
2. For a real check, select all the files in your staging folder together, including updater YAML. Enter the target version without a leading `v`, for example `1.2.3`.
3. Enter **one exact, case-sensitive filename per line**, taken from your release plan. Do not generate this list from the files you just selected: a missing installer would also be missing from the list.
4. Click **Run preflight**. Fix the source of any error, regenerate affected files and select the new files before rerunning. Use **Export JSON** to keep the file inventory and findings.

Files are read on your device, never uploaded or executed by the checker. The browser accepts up to **1,000 files**, hashed one at a time, with a limit of **256 MiB per file**; use the streaming CLI for larger builds. Review a report before sharing it: it includes filenames, sizes and digests.

## Choose an edition

| Use case | What to use |
| --- | --- |
| Windows desktop, no Node.js | Launch `ReleaseDoctor-0.1.0-windows-x64.exe` on x64 Windows. This portable launcher opens the workbench in your browser using a local server. Keep its console open while checking; close it to stop. The EXE is unsigned. Follow your organization's software policy; do not disable protections. |
| iPhone or iPad | Open the HTTPS site in Safari. Choose **Share → Add to Home Screen** (enable **Open as Web App** if offered). Select files via Files. This is a web app, not an IPA or App Store download. Open it online first and check offline readiness under **Guide → Installation & offline use**. [Apple's instructions](https://support.apple.com/en-az/guide/iphone/iphea86e5236/26/ios/26) |
| Android | Open the HTTPS site in Chrome. If the browser offers installation, use its menu to add the web app. No APK is required. |
| Other desktop browsers | Use the site directly; Edge and Chrome can also install it using the browser's app menu where supported. Installing the PWA is optional. |
| CI, large files, or a terminal | Download the CLI tarball `release-doctor-0.1.0.tgz`. Install with Node.js 20+ and npm as shown below. This command installs the downloaded package, not a similarly named public registry package. |

### Reproduce a failure

Install the CLI from the folder where you saved the tarball:

```sh
npm install --global ./release-doctor-0.1.0.tgz
release-doctor --version
```

In the **source checkout**, run these four commands. The included generator needs **new** directory names; it refuses to overwrite existing folders. The ZIP is deliberately made of text bytes, not an installable archive.

```sh
node docs/examples/make-demo.mjs ./demo-good
release-doctor check --dir ./demo-good --version 1.2.3 --expect latest-mac.yml --expect Orbit-1.2.3-mac.zip
node docs/examples/make-demo.mjs ./demo-stale --stale
release-doctor check --dir ./demo-stale --version 1.2.3 --expect latest-mac.yml --expect Orbit-1.2.3-mac.zip
```

The first check passes. The second identifies `SHA512_MISMATCH`: only one byte changed. In a real build, regenerate the updater metadata **from the final artifact**, not by copying a new digest into an old feed. The same commands run in PowerShell. If PowerShell blocks npm's script wrapper, use `npm.cmd` and `release-doctor.cmd`.

For automation, add `--json` for machine-readable stdout or `--report ./release-report.json` for a **new file outside the staging folder**. Existing reports are not overwritten. Exit status: **0** pass, **1** failed checks, **2** usage or I/O error. Put this step *after staging and before uploading*. Include the entire intended inventory, not a glob. A version-specific filename is just an example:

```yaml
# A GitHub Actions step; assumes Node 20+, the CLI installed, and files already staged.
- name: Check staged release
  run: release-doctor check --dir ./stage --version 1.2.3 --expect latest.yml --expect Orbit-Setup-1.2.3.exe --report ./release-report.json
```

## What the check covers

![A staged folder and a release plan are checked locally before the decision to upload](https://sssjack.github.io/release-doctor/readme-images/release-flow.svg)

[Open the original image on the website](https://sssjack.github.io/release-doctor/readme-images/release-flow.svg)

| Check | What can go wrong |
| --- | --- |
| Exact, flat inventory | A promised installer is absent; a test build slipped in; a file is empty; two names collide by case or Unicode normalization. |
| Feed version and local targets | A stale feed declares the previous version, or an entry's URL does not identify a file in the folder. Remote URLs and nested paths are not resolved. |
| Byte size and SHA-512 | The filename looks correct, but `files[].size` or base64 `files[].sha512` does not match the staged artifact. The report also records actual SHA-256 digests. |
| macOS updater ZIP | A macOS update feed lists a DMG but no ZIP. This failure was reported in [AMD GAIA #1393](https://github.com/amd/gaia/issues/1393). A matching filename is not a test of the archive's contents. |

Keep the staging folder unchanged from inspection through upload. A filename without a recognizable version is allowed; filename checks are a clue, not proof of the version inside a binary. If you use staged rollouts, specify `stagingPercentage` as an integer from 0 to 100.

**Scope:** The checker treats staged `.yml` and `.yaml` files as Electron updater manifests. It supports a strict, flat subset with a block `files:` list, not arbitrary YAML, custom providers or remote URLs. The shared parser caps a feed at 262,144 UTF-16 code units; the browser also rejects YAML input over 1 MiB and the CLI over 2 MiB before parsing. Unsupported syntax is an error, not a pass. Keep unrelated YAML outside the release folder. Do not strip a signature or alter a production feed just to get a green result.

## Use the right tool for the question

| Question | Tool and trade-off |
| --- | --- |
| “Does the folder we are about to upload match the plan and Electron feed?” | **ReleaseDoctor:** local file bytes and an explicit inventory, before publication. It cannot tell if the later upload succeeded. |
| “Which files did users actually receive on GitHub?” | [ReleaseGuard](https://github.com/marketplace/actions/releaseguard-release-asset-quality-gate) inspects published GitHub Release assets, checks platform coverage and some binary headers, and advises which download fits a device. Use it after upload; ReleaseDoctor does not inspect executable architectures. |
| “Did a trusted publisher authorize this update?” | Use your signing and updater verification pipeline. The [electron-builder v27 preview documentation](https://www.electron.build/docs/features/signed-update-manifests/) describes signed feed verification; consult the documentation for your installed version. Matching hashes alone do not identify a publisher. |

A pass is not proof of archive validity, a safe executable, notarization, or a successful update. Test an upgrade from a previously installed version on each supported platform.

## Run or deploy your own copy

- **Test the source:** with Node.js 20+, run `npm test` from the repository root.
- **Host the workbench:** deploy the static web files over HTTPS, not via `file://`. Only the app files belong on the web host. Do not host your staging directory.
- **GitHub Pages:** use the repository's Pages workflow and choose **Settings → Pages → Build and deployment → GitHub Actions**. Open the URL reported by the successful deployment. [GitHub Pages workflow guide](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

#### Build and preview locally

From the source checkout, build once and serve the generated folder with Python 3. Then open <http://127.0.0.1:8000/>. On Windows you can use `py -3` instead of `python3`.

```sh
npm run build:site
python3 -m http.server 8000 --bind 127.0.0.1 --directory build/site
```

Deploy the **contents** of `build/site/` as your static site, or extract `release-doctor-0.1.0-web.zip` at the host's site root. With GitHub Pages, run [the Pages workflow](.github/workflows/pages.yml) on `main` after selecting GitHub Actions as the source. [The CI workflow](.github/workflows/ci.yml) and [release workflow](.github/workflows/release.yml) are separate.

#### Build the packages

With Node.js 20+, npm, and Go 1.22+ on PATH, run `npm run dist` from a clean checkout. The `dist/` folder contains the CLI tarball, static web ZIP, portable Windows x64 / Linux x64 / macOS arm64 launchers, and `SHA256SUMS.txt`. On Windows, compare the result of `Get-FileHash ./ReleaseDoctor-0.1.0-windows-x64.exe -Algorithm SHA256` with the matching line in the checksum file. This detects a damaged download; it does not authenticate the publisher. To use only the CLI from source, run `node cli/index.mjs --help`; Go is not required.

[MIT license](LICENSE).
