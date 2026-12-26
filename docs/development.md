# ScoreFlow 开发指南

[返回项目首页](../README.md)

## 本地运行

使用 Node.js 24 和 npm。

```sh
git clone https://github.com/chnliangxy/scoreflow.git
cd scoreflow
npm ci
npm run dev
```

打开终端显示的本机地址，点击「导入曲谱」。首次试用可选择 [音阶示例](../tests/scale.musicxml)。点击音符后按播放，或点击右上角的麦克风，允许录音后开始弹奏。浏览器使用麦克风需要 localhost 或 HTTPS。

## 开发与测试

| 命令 | 用途 |
| --- | --- |
| `npm test` | 运行识谱、节奏、布局和听音跟踪测试。依赖私人样谱的用例会自动跳过 |
| `npm run test:pdf -- "score.pdf"` | 输出本机 PDF 的逐页识别统计 |
| `npm run build` | 类型检查并生成 Web 应用到 `dist/` |
| `npm run preview` | 在本机预览构建结果 |
| `npm run apk` | 构建并签名 Android 测试包 |
| `npm run release:android` | 构建并签名 Android 测试包，校验后输出同一局域网内有效 30 分钟的下载链接和二维码，服务运行期间保持终端打开 |

Web 版采用 React、TypeScript、Vite 与 PWA。PDF.js 解析谱页，Verovio 排版 MusicXML，Web Audio 调度钢琴采样。安卓端通过 WebView 加载本地资源，使用 AudioRecord 采集琴声。

本地基础识谱直接在前端运行。如需使用 Web 版的额外识谱服务，请安装 Python 3 和 [Audiveris](https://github.com/Audiveris/audiveris)，在启动开发服务器前设置环境变量 `AUDIVERIS_BIN` 指向其可执行文件。静态部署不包含这个接口。

## 构建 Android 测试包

在 macOS 或 Linux 上准备 Bash、zip、OpenSSL、JDK 17、Android SDK Platform 35 与 Build Tools 35。安装 npm 依赖后，按本机安装路径设置以下变量。

```sh
export FOLIO_JDK="$JAVA_HOME"
export FOLIO_BUILD_TOOLS="$ANDROID_HOME/build-tools/35.0.0"
export FOLIO_ANDROID_JAR="$ANDROID_HOME/platforms/android-35/android.jar"
npm run apk
```

安装包生成在 `output/android/`，最低支持 Android 8.0。首次构建会在 `.tools/android/` 创建本机测试签名，请妥善保管并避免提交。使用同一签名才可覆盖更新。默认构建不包含私人样谱。

## 识谱与跟谱限制

未识别的页面仍可手动阅读，单行演奏、播放和听音跟谱会跳过这些页。环境噪音、踏板混响和相似乐句可能影响定位。公开提交谱例前，请确认有权分享对应内容。

## 分支

`main` 是默认分支，日常开发和功能贡献使用 `develop`。`release/0.1` 和 `release/0.2` 分别维护对应的发布系列。
