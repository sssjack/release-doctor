# ReleaseDoctor

**Electron の更新が壊れていないか、アップロードする前にチェック。**

[English](README.md) · [简体中文](README.zh.md) · 日本語

[公式サイト / 検査台](https://sssjack.github.io/release-doctor/?lang=ja) · [ダウンロード](https://github.com/sssjack/release-doctor/releases)

`latest-mac.yml` を生成した後に ZIP を作り直すと、ファイル名もサイズも同じなのに、マニフェストのハッシュ値だけが古いまま残ることがあります。ReleaseDoctor は、配布予定の一覧、更新マニフェスト、手元のファイルの中身を照合します。手元で確かめるならブラウザ版、公開ジョブを自動で止めたいなら CLI を使います。

![ワークベンチの実画面：不整合のあるサンプルを検査した結果](https://sssjack.github.io/release-doctor/readme-images/site-workbench.ja.png)

[公式サイトで元画像を開く](https://sssjack.github.io/release-doctor/readme-images/site-workbench.ja.png)

[デスクトップ画面](docs/assets/site-desktop.png) · [モバイル画面](docs/assets/site-mobile.png) · [CLI で不一致を再現する](#cli-で不一致を再現する)

## ブラウザで検査する

1. 「検査台」を開きます。「不備のあるサンプル」でエラーの表示を確認し、「正常なサンプル」と見比べてください。どちらも実際の検査処理を使います。アカウントも手元のファイルも不要です。
2. 自分のリリースを検査するには、更新用 YAML を含む配布対象のファイルをまとめて選びます。対象バージョンは先頭の `v` を付けず、`1.2.3` のように入力します。
3. **配布計画**をもとに、マニフェスト自体も含め、予定しているファイル名を一行ずつ入力します。大文字と小文字は区別されます。選択したファイルから一覧を作ると、ビルドし忘れたファイルに気づけません。
4. 「検査を実行」を選びます。不合格なら原因を修正し、生成し直したファイルを改めて選んでください。結果は JSON として保存できます。

検査対象のファイルは端末内で読み取り、アップロードも実行もしません。ブラウザでは **1 回につき最大 1,000 ファイル**を選択できます。順番にハッシュを計算し、**1 ファイルあたり 256 MiB まで**対応します。それより大きい場合は、ストリーミングで処理する CLI を使ってください。レポートを共有する前に、ファイル名、サイズ、ハッシュ値が含まれることを確認してください。

## 使い方を選ぶ

| 用途 | 手順 |
| --- | --- |
| Windows で使いたい。Node.js は入れたくない | x64 版 Windows で `ReleaseDoctor-0.1.0-windows-x64.exe` を起動します。インストール不要のランチャーがローカルサーバーを立ち上げ、ブラウザでワークベンチを開きます。使用中はコンソールを開いたままにし、終了時に閉じます。EXE は未署名です。端末のソフトウェア利用規程に従い、保護機能を無効にしないでください。 |
| iPhone / iPad で使いたい | Safari で HTTPS のサイトを開き、「共有 → ホーム画面に追加」を選びます。「Web アプリとして開く」があればオンにします。検査対象は「ファイル」から選択します。これは Web アプリで、IPA や App Store 配布のアプリではありません。初回はオンラインで開き、「使い方 → インストールとオフライン利用」で準備状況を確認してください。[Apple の手順](https://support.apple.com/ja-jp/guide/iphone/iphea86e5236/ios) |
| Android で使いたい | Chrome で HTTPS サイトを開きます。インストール項目が表示されれば、メニューから Web アプリを追加できます。APK は不要です。 |
| デスクトップのブラウザで使いたい | サイトを開くだけで使えます。対応する Edge や Chrome では、ブラウザのメニューからアプリとしてインストールすることもできます。 |
| CI やターミナルで使いたい。大きなファイルを扱いたい | CLI のアーカイブ `release-doctor-0.1.0.tgz` を取得し、Node.js 20 以降と npm でインストールします。下記の手順は、公開レジストリの同名パッケージではなく、取得したファイルを使います。 |

### CLI で不一致を再現する

ダウンロード先のフォルダで CLI をインストールします。

```sh
npm install --global ./release-doctor-0.1.0.tgz
release-doctor --version
```

次の四つのコマンドは、**ソースを取得したリポジトリのルート**で実行します。サンプル作成には新しいフォルダ名が必要です。同名のフォルダがあっても上書きしません。ZIP という名前のファイルにはテスト用のテキストだけが入っており、本物のアーカイブではありません。

```sh
node docs/examples/make-demo.mjs ./demo-good
release-doctor check --dir ./demo-good --version 1.2.3 --expect latest-mac.yml --expect Orbit-1.2.3-mac.zip
node docs/examples/make-demo.mjs ./demo-stale --stale
release-doctor check --dir ./demo-stale --version 1.2.3 --expect latest-mac.yml --expect Orbit-1.2.3-mac.zip
```

最初は合格します。二回目は 1 バイトだけ内容が違うため、`SHA512_MISMATCH` で失敗します。実際にこの不一致が起きたときは、古いマニフェストを手で書き換えるのではなく、**最終成果物から更新マニフェストを生成し直してください**。同じコマンドを PowerShell でも使用できます。実行ポリシーで npm のラッパーがブロックされる場合は、`npm.cmd` と `release-doctor.cmd` を使用します。

自動化では `--json` で標準出力を機械可読にできます。`--report ./release-report.json` を指定すると、**検査対象のディレクトリ外に新規ファイルとして**保存します。既存のレポートは上書きしません。終了コードは **0** が合格、**1** が検査不合格、**2** が引数または入出力のエラーです。成果物を集めた後、アップロードする前に、予定するファイルをワイルドカードではなく名前で列挙します。

```yaml
# GitHub Actions のステップ例。Node.js 20 以降、CLI、配布予定ファイルは準備済みとします。
- name: Check staged release
  run: release-doctor check --dir ./stage --version 1.2.3 --expect latest.yml --expect Orbit-Setup-1.2.3.exe --report ./release-report.json
```

## 検査項目

![予定の一覧、実際のファイル、更新マニフェストをアップロード前に照合する流れ](https://sssjack.github.io/release-doctor/readme-images/release-flow.ja.svg)

[公式サイトで元画像を開く](https://sssjack.github.io/release-doctor/readme-images/release-flow.ja.svg)

| 検査項目 | 見つかる問題 |
| --- | --- |
| 一つの階層にまとめた配布ファイル一覧 | インストーラの欠落、テストビルドの混入、空のファイル、大文字・小文字や Unicode 正規化による名前の衝突。 |
| フィードのバージョンと参照先 | 前回のバージョンを指すマニフェスト、存在しないファイルへの参照。リモート URL やサブディレクトリはたどりません。 |
| バイト数と SHA-512 | 名前は正しいのに `files[].size` や Base64 の `files[].sha512` が手元のファイルと一致しないケース。レポートには実測した SHA-256 も記録します。 |
| macOS 更新用の ZIP | 更新マニフェストに DMG しかなく、ZIP が載っていないケース。[AMD GAIA #1393](https://github.com/amd/gaia/issues/1393) に実際の報告があります。名前の一致だけで ZIP の中身が正しいとは判断できません。 |

検査開始からアップロード完了まで、対象フォルダを変更しないでください。バージョン番号を読み取れないファイル名も使えます。名前の検査だけでは、バイナリ内部のバージョンは確認できません。段階的ロールアウトを使う場合、`stagingPercentage` は 0 から 100 の整数で指定します。

**対応範囲：**検査対象の `.yml` と `.yaml` はすべて Electron の更新マニフェストとして扱います。ブロック形式の `files:` リストを使う限られた形式に対応しており、任意の YAML、カスタム配信方式、リモート URL 全般には対応していません。共通パーサーの上限はマニフェストあたり 262,144 UTF-16 コード単位です。これに加え、読み込み時の YAML ファイルの上限はブラウザで 1 MiB、CLI で 2 MiB です。未対応の構文はエラーにします。関係のない YAML は配布用フォルダから分けてください。合格させるために署名を取り除いたり、本番のフィードを変更したりしないでください。

## ほかのツールとの使い分け

| 確かめたいこと | 適したツール |
| --- | --- |
| 「これからアップロードするファイルと、予定一覧・更新マニフェストは一致しているか」 | **ReleaseDoctor** は公開前、ローカルにある実際のファイルを照合します。その後のアップロードが成功したかは分かりません。 |
| 「利用者が GitHub から実際に取得できるファイルは何か」 | [ReleaseGuard](https://github.com/marketplace/actions/releaseguard-release-asset-quality-gate) は公開済みの GitHub Release が対象です。プラットフォームの網羅状況や一部の実行形式のヘッダーを確認し、端末に合うダウンロードを案内します。アップロード後の確認に向いています。ReleaseDoctor は実行ファイルのアーキテクチャを調べません。 |
| 「信頼できる発行元が承認した更新か」 | 署名とアップデータ側の検証を使います。[electron-builder v27 プレビュー版の文書](https://www.electron.build/docs/features/signed-update-manifests/) は署名付きマニフェストの検証を説明しています。実際に使うバージョンの文書を参照してください。ハッシュ値の一致だけでは発行元を確認できません。 |

合格しても、アーカイブの正常性、実行ファイルの安全性、公証、アップデートの成功を保証するものではありません。対象プラットフォームごとに、インストール済みの旧バージョンから実際に更新して確認してください。

## ローカルでのテストとデプロイ

- **ソースのテスト：**Node.js 20 以降を用意し、リポジトリのルートで `npm test` を実行します。
- **セルフホスト：**静的サイトを HTTPS で配信します。`file://` で直接開かないでください。サーバーに置くのは Web アプリだけです。検査する配布フォルダを公開する必要はありません。
- **GitHub Pages：**リポジトリの Pages ワークフローを使い、**Settings → Pages → Build and deployment** のソースで **GitHub Actions** を選びます。デプロイが成功したら、ワークフローに表示される URL を開きます。[GitHub Pages の公式ガイド](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

#### ローカルでプレビューする

ソースのルートでビルドし、Python 3 でローカル専用サーバーを起動します。次に <http://127.0.0.1:8000/> を開きます。Windows では `python3` を `py -3` に置き換えられます。

```sh
npm run build:site
python3 -m http.server 8000 --bind 127.0.0.1 --directory build/site
```

静的サイトとして配信するには、`build/site/` の**中身**をサイトのルートに配置します。`release-doctor-0.1.0-web.zip` をそこに展開しても構いません。GitHub Pages の場合は、前述のソース設定を行ってから、`main` で [Pages ワークフロー](.github/workflows/pages.yml)を実行します。[CI](.github/workflows/ci.yml) や[リリース用ワークフロー](.github/workflows/release.yml)とは別です。

#### 配布パッケージをビルドする

Node.js 20 以降、npm、Go 1.22 以降が端末の PATH にある状態で、クリーンなソースツリーから `npm run dist` を実行します。`dist/` に CLI のアーカイブ、静的サイトの ZIP、Windows x64・Linux x64・macOS arm64 用のポータブルランチャー、`SHA256SUMS.txt` が生成されます。Windows では `Get-FileHash ./ReleaseDoctor-0.1.0-windows-x64.exe -Algorithm SHA256` を実行し、該当するチェックサムと照合できます。ダウンロード時の破損は検出できますが、発行元の本人確認にはなりません。CLI だけなら `node cli/index.mjs --help` でソースから直接使えます。Go は不要です。

[MIT ライセンス](LICENSE)。
