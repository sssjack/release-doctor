# ReleaseDoctor

**别等用户点了「检查更新」，才发现这次 Electron 更新装不上。**

[English](README.md) · 简体中文 · [日本語](README.ja.md)

[官网 / 检查台](https://sssjack.github.io/release-doctor/?lang=zh) · [下载安装包](https://github.com/sssjack/release-doctor/releases)

打包后重新生成了 ZIP，文件名和大小都没变，`latest-mac.yml` 里记录的校验值却已经过期。ReleaseDoctor 会在上传前核对三样东西：计划发布哪些文件、更新清单写了什么、目录里实际是什么。偶尔发版，用浏览器工作台；经常发版，把命令行检查接在上传步骤之前。

![工作台实拍：故障样例的检查结果及问题位置](https://sssjack.github.io/release-doctor/readme-images/site-workbench.zh.png)

[在官网打开原图](https://sssjack.github.io/release-doctor/readme-images/site-workbench.zh.png)

[桌面首页](docs/assets/site-desktop.png) · [手机界面](docs/assets/site-mobile.png) · [动手复现一次错误](#动手复现一次错误)

## 在浏览器里检查

1. 打开「检查台」。先点「故障样例」，看看出错时能拿到什么线索；再点「正常样例」对照。两者都实际调用校验器，无需登录或准备文件。
2. 检查自己的发布包时，一次选齐待发布文件和更新清单。在目标版本栏填 `1.2.3` 这样的版本号，不带 `v`。
3. 根据**事先确定的发布计划**填写预期文件名：每行一个，区分大小写，清单文件本身也要列入。不要从当前目录自动抄一遍：漏打的安装包也会跟着从预期清单中消失。
4. 点「开始检查」。按报告定位原因，重新生成受影响的文件，再次选择并检查。需要留档时，导出 JSON。

检查过程在本机完成，不上传、不运行所选文件。网页端一次最多选择 **1,000 个文件**，逐个计算摘要，**单文件上限 256 MiB**；更大的包请用流式读取的 CLI。报告包含文件名、大小与摘要，发给别人前先看一眼。

## 选哪个版本？

| 场景 | 使用方式 |
| --- | --- |
| Windows 桌面，不装 Node.js | 在 x64 Windows 上运行 `ReleaseDoctor-0.1.0-windows-x64.exe`。这是便携启动器，会启动本地服务并用浏览器打开工作台。使用时保留控制台窗口，关闭即可退出。EXE 未签名，请遵守设备的软件安全策略，不要关闭系统防护。 |
| iPhone / iPad | 在 Safari 打开 HTTPS 网站，选「分享 → 添加到主屏幕」；若出现「作为网页 App 打开」则开启。通过「文件」选择待检文件。这是网页 App，不是 IPA 或 App Store 安装包。首次需联网；离线前，在「使用指南 → 安装与离线使用」确认已就绪。[Apple 官方步骤](https://support.apple.com/zh-cn/guide/iphone/iphea86e5236/ios) |
| Android | 在 Chrome 打开 HTTPS 网站。如果菜单中出现安装选项，可把网页 App 加到主屏幕，无需 APK。 |
| 其他桌面浏览器 | 直接打开网站即可。支持安装的 Edge、Chrome 还可以在浏览器菜单中将它安装为应用，不安装也不影响检查。 |
| CI、大文件或终端 | 下载 `release-doctor-0.1.0.tgz`；使用 Node.js 20+ 和 npm 安装。下面的命令安装本地文件，不会去公共注册表里找同名工具。 |

### 动手复现一次错误

先在下载目录安装 CLI：

```sh
npm install --global ./release-doctor-0.1.0.tgz
release-doctor --version
```

然后在**项目源码根目录**运行下面四条命令。示例脚本只创建新目录，已有同名目录会停止；其中的 ZIP 是测试用的文本数据，并非真正的安装包。

```sh
node docs/examples/make-demo.mjs ./demo-good
release-doctor check --dir ./demo-good --version 1.2.3 --expect latest-mac.yml --expect Orbit-1.2.3-mac.zip
node docs/examples/make-demo.mjs ./demo-stale --stale
release-doctor check --dir ./demo-stale --version 1.2.3 --expect latest-mac.yml --expect Orbit-1.2.3-mac.zip
```

第一次检查通过；第二次报 `SHA512_MISMATCH`，因为文件内容只改了一个字节。真实发版时，应当**用最终的发布包重新生成更新清单**，而不是手改旧清单里的摘要。以上命令也适用于 PowerShell；若脚本策略阻止 npm 的包装脚本，可改用 `npm.cmd` 和 `release-doctor.cmd`。

需要机器读取时加 `--json`，结果会输出到标准输出；加 `--report ./release-report.json` 可以将报告写入**待检目录外的新文件**，不会覆盖已有报告。退出码：**0** 检查通过，**1** 发现发布错误，**2** 参数或读写出错。像下面这样把检查放在「文件归集完成」和「开始上传」之间，逐个列出预期文件，不使用通配符：

```yaml
# GitHub Actions 步骤示例：假定已安装 Node.js 20+ 和 CLI，发布文件也已就位。
- name: Check staged release
  run: release-doctor check --dir ./stage --version 1.2.3 --expect latest.yml --expect Orbit-Setup-1.2.3.exe --report ./release-report.json
```

## 能查什么？

![将发布计划、实际文件和更新清单在上传之前进行比对的流程](https://sssjack.github.io/release-doctor/readme-images/release-flow.zh.svg)

[在官网打开原图](https://sssjack.github.io/release-doctor/readme-images/release-flow.zh.svg)

| 检查项 | 典型问题 |
| --- | --- |
| 单层目录里的完整文件清单 | 少了应发的安装包、多了测试包、文件为空，或两个文件名仅在大小写、Unicode 表示方式上不同。 |
| 更新版本、引用的文件 | 清单写着上一个版本；引用的文件不在目录里。不会联网查找远程 URL，也不沿嵌套路径找文件。 |
| 实际字节数与 SHA-512 | 文件名没错，但 `files[].size` 或 Base64 格式的 `files[].sha512` 与文件内容不符。报告另列实际文件的 SHA-256。 |
| macOS 更新用的 ZIP | macOS 更新清单只列 DMG，没列 ZIP。[AMD GAIA #1393](https://github.com/amd/gaia/issues/1393) 记录过这类故障。仅凭文件名符合条件不能证明 ZIP 能正常解压。 |

从开始检查到上传完毕，不要再修改待发布目录。允许不含可识别版本号的文件名；检查文件名只能提供线索，并不能证明二进制内部的版本。若使用分阶段推送，`stagingPercentage` 请填 0 至 100 的整数。

**适用范围：**待检目录中的 `.yml`、`.yaml` 一律按 Electron 更新清单处理。支持含块列表 `files:` 的有限格式，不是通用 YAML 解析器，不支持所有自定义更新源或远程 URL。共用解析器将单份清单限制为 262,144 个 UTF-16 码元；进入解析前，网页端另有 1 MiB 的 YAML 文件大小上限，CLI 为 2 MiB。遇到不支持的写法会报错，而不是跳过。与发布无关的 YAML 请放在目录外；不要为了「通过」而删签名或改生产清单。

## 和其他工具怎么搭配？

| 你想确认什么？ | 该用什么？ |
| --- | --- |
| 「准备上传的这一批文件，和计划、更新清单一致吗？」 | **ReleaseDoctor** 在公开发布前核对本机实际文件，无需先上传。它看不到之后是否漏传。 |
| 「GitHub 用户最终能下载到什么？」 | [ReleaseGuard](https://github.com/marketplace/actions/releaseguard-release-asset-quality-gate) 检查已发布的 GitHub Release，关注平台是否覆盖、部分可执行文件头标示的架构，以及用户该选哪个下载项。适合上传后用。ReleaseDoctor 不检查二进制架构。 |
| 「这份更新是否来自受信任的发布者？」 | 交给签名与客户端验签流程。[electron-builder v27 预览版文档](https://www.electron.build/docs/features/signed-update-manifests/) 描述了更新清单签名；请以所用版本的文档为准。文件与清单的摘要相同，不能证明发布者身份。 |

通过检查不代表压缩包能解开、二进制文件安全、已通过公证或一定能升级。发布前仍应在各支持平台上，从一个已安装的旧版本实际升级一次。

## 本地运行与部署

- **测试源码：**安装 Node.js 20+，在仓库根目录运行 `npm test`。
- **自托管工作台：**通过 HTTPS 部署静态网页，而不是双击 `file://` 文件。只部署工作台本身，不要把待检发布目录传到网页服务器上。
- **GitHub Pages：**使用仓库内的 Pages 工作流，在 **Settings → Pages → Build and deployment** 将来源选为 **GitHub Actions**。部署成功后，打开该次运行给出的网址。[GitHub 官方部署指南](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

#### 从源码预览网页

在源码根目录构建后，用 Python 3 启动仅监听本机的预览服务，浏览器打开 <http://127.0.0.1:8000/>。Windows 可将 `python3` 换为 `py -3`。

```sh
npm run build:site
python3 -m http.server 8000 --bind 127.0.0.1 --directory build/site
```

部署时上传 `build/site/` **里面的内容**，也可以将 `release-doctor-0.1.0-web.zip` 解压到静态站点根目录。使用 GitHub Pages 时，按上文选择 GitHub Actions 后，在 `main` 上运行[站点部署工作流](.github/workflows/pages.yml)；它与[源码 CI](.github/workflows/ci.yml)、[发布工作流](.github/workflows/release.yml)是分开的。

#### 自行构建发行包

准备 Node.js 20+、npm、Go 1.22+，确保能在终端调用；在干净的源码目录运行 `npm run dist`。`dist/` 中会生成 CLI 安装包、静态网页 ZIP、Windows x64 / Linux x64 / macOS arm64 便携启动器，以及 `SHA256SUMS.txt`。Windows 可运行 `Get-FileHash ./ReleaseDoctor-0.1.0-windows-x64.exe -Algorithm SHA256`，将结果与校验文件中该文件对应的一行比对。这能发现下载损坏，不等于验证发布者身份。若只想用源码运行 CLI，可直接执行 `node cli/index.mjs --help`，无需 Go。

[MIT 开源协议](LICENSE)。
