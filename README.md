# ScoreFlow · 自由钢琴谱

导入 PDF 或乐谱图片，ScoreFlow 会在本地识别钢琴谱。打开麦克风或连接 MIDI 键盘，乐谱就会跟随演奏自动翻页。用手机演奏时，可以放大单行谱面，让它随演奏分段滚动，右半屏留给接下来要弹的音符。

支持 Android 和 Web，离线可用，无需注册。

![ScoreFlow 手机横屏单行演奏，听音跟随光标标出当前弹奏位置，右侧保留后续小节供预读](docs/images/single-line-follow.jpg)

## 功能

- **曲谱库**　导入 PDF、PNG、JPEG、WebP、MusicXML、MXL 和 MIDI，按文件夹、收藏和最近打开管理。
- **识谱与校对**　结合 PDF 矢量路径与图像识别钢琴大谱表。可校音、补音、删除补音、调整时值和撤销，也可手写标注并导出 PDF。
- **阅读与播放**　支持横屏双页、单行预读、净谱模式、黑键标注、虚拟键盘、变速和延音踏板。
- **听音翻谱**　在设备上分析钢琴起音和音高，跟踪小节并自动翻页。点按谱面可重新定位。

## 多张图片合成一份曲谱

在「导入曲谱」中多选图片，勾选「合并成一份多页曲谱」。图片默认按文件名中的数字排序，用上下箭头调整页序，可填写曲名。点「合并识别」后，所有图片保存为同一份曲谱，每张一页，最多 100 页。若混选了其他格式，先取消勾选非图片文件。

## MIDI 文件导入

选择 .mid 或 .midi 文件即可生成可阅读、播放和跟谱的钢琴大谱表，也可与其他格式一起批量导入。支持按节拍计时的标准 MIDI 0 型和 1 型。合并非打击乐轨道，按中央 C 分谱表，使用首个速度和初始拍号。谱面按三十二分音符网格近似排版，播放保留按键起止节拍。暂不还原中途变速、变拍、踏板或原乐器音色。

## 翻页方向

普通读谱时上滑到下一页，下滑回上一页，左右滑动仍可用。长页先滚动到边缘，再滑动翻页。进入「设置 → 自动翻页」可在「上下衔接」（默认）和「左右衔接」之间切换，适用于听音、MIDI 跟谱和播放。单行演奏仍横向滚动。

## 批量识谱

点「导入曲谱」后多选文件（安卓可长按第一份文件），确认列表后点「开始识别」。每个文件独立成谱，依次识别并保存到当前文件夹。单份导入失败时会继续处理下一份。可在当前曲谱完成后停止，已保存的曲谱会保留。处理期间请保持应用打开。

当前列表有未识别页时，点「批量补识别」可勾选已有曲谱，在本机重试没有小节数据的 PDF 或图片页。已识别页、校音和手写标注会保留。结果中的页数按是否有小节数据统计，音高和节奏仍需校对。

## 连接电钢琴

打开乐谱，点麦克风图标，选择跟谱输入和设备端口。默认接收全部 16 个通道，可按通道过滤伴奏，移调范围为上下 24 个半音。点「开始 MIDI 跟谱」后，按键、力度与延音踏板会显示在谱面上方。MIDI 模式只读输入，应用不采集声音、不回放按键，耳机接在电钢琴上即可练习。点击谱面可重新定位，断线后请重新选择端口。

| 连接 | 使用方法 |
| --- | --- |
| USB MIDI | 将琴的 USB TO HOST 接到手机或电脑，手机需支持 USB 主机模式。五针 DIN 或 TRS MIDI OUT 需经兼容的 MIDI 接口转换为 USB |
| 蓝牙 MIDI | 安卓版可扫描附近的 BLE MIDI 设备。旧版安卓可能需要开启定位。网页版先在系统中连接蓝牙 MIDI，再选择系统提供的输入端口 |
| 系统 MIDI | 选择虚拟键盘、DAW、回环端口等。RTP-MIDI 等网络设备需先在系统或桥接应用中建立会话，并作为 MIDI 输入端口提供给应用 |

Web 版使用 [Web MIDI API](https://developer.mozilla.org/en-US/docs/Web/API/Web_MIDI_API)，需支持该接口的浏览器、HTTPS 或 localhost 及用户授权。网页不能可靠区分端口的物理连接类型，各模式均列出浏览器提供的全部 MIDI 输入。安卓使用 [Android MIDI API](https://developer.android.com/reference/android/media/midi/package-summary)，除 MIDI 1.0 外，安卓 13 及以上可以读取系统暴露的 UMP 端口，解析 MIDI 1.0 和 2.0 音符与控制器消息，不主动进行 MIDI-CI 协商。MPE 设备可用全部通道接收按键，不跟踪连续弯音。蓝牙音频和普通音频线不能传输 MIDI 消息。

## 快速开始

使用 Node.js 24 和 npm。

```sh
git clone https://github.com/chnliangxy/scoreflow.git
cd scoreflow
npm ci
npm run dev
```

打开终端显示的本机地址，点击「导入曲谱」。首次试用可选择 [音阶示例](tests/scale.musicxml)。点击音符后按播放，或点击右上角的麦克风，允许录音后开始弹奏。浏览器使用麦克风需要 localhost 或 HTTPS。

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

## 数据与限制

乐谱和标注保存在本机 IndexedDB。清除站点数据或卸载应用可能丢失这些数据，请保留原件并导出重要标注。听音功能在本地计算频谱，不保存或上传录音。

识谱适合清晰、水平的钢琴双行谱。复杂节奏、装饰音、反复记号和临时变音可能需要手动校对。未识别页仍可手动阅读，单行、播放和听音会跳过这些页。环境噪音、踏板混响和相似乐句可能影响跟踪。

## 分支与贡献

- `main` 为默认分支。
- `develop` 用于日常开发，请向该分支提交功能改动。
- `release/0.1` 用于 0.1 系列发布维护。

详见 [更新记录](CHANGELOG.md)。报告识谱问题时请提供复现步骤、设备和版本，公开上传前请确认有权分享对应的谱例。

## 许可与署名

本项目自有代码采用 [MIT 许可证](LICENSE)。第三方依赖及素材保留各自的许可。

钢琴采样来自 Alexander Holm 的 [Salamander Grand Piano V3](https://github.com/sfzinstruments/SalamanderGrandPiano)，按 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) 署名。项目采用 [Tone.js 示例音源](https://github.com/Tonejs/Tone.js/blob/dev/examples/sampler.html) 的部分 MP3，在播放时变调并应用音量包络。署名文件见 `public/piano/CREDITS.txt`。
