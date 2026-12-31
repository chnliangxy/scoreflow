# ScoreFlow · 自由钢琴谱

ScoreFlow 是一款支持 Android 和 Web 的开源钢琴谱应用。用麦克风听音，或连接 MIDI 电钢琴，乐谱就能跟着你的演奏自动翻页。无需注册，可离线练琴。

**[下载 Android 版](https://github.com/chnliangxy/scoreflow/releases/latest)**　·　[更新记录](CHANGELOG.md)　·　[本地运行与构建](docs/development.md)

![手机横屏单行演奏，光标标出当前弹奏位置，右侧保留下一段乐谱供预读](docs/images/single-line-follow.jpg)

## 微信小程序

用微信扫一扫下方小程序码，打开 **自由钢琴谱**。在手机上浏览时，可先保存图片，再用微信「扫一扫」从相册选择。

<p align="center">
  <img src="docs/images/wechat-miniprogram.jpg" width="215" height="215" alt="自由钢琴谱微信小程序码">
</p>

进入「曲谱库」后，点「导入曲谱」即可开始练习。需要换设备时，可在「我的」中登录微信，使用「曲谱云备份」保存曲谱、校音和批注。每个账号有 30 MB 免费空间。

## 核心功能

- **跟谱与翻页**　用麦克风跟随琴声，或通过 USB、蓝牙连接 MIDI 电钢琴，戴耳机也能练习。
- **导入与识谱**　批量导入 PDF、图片、MusicXML 和 MIDI 文件。纸谱拍成多张照片后，可以合成一份曲谱。
- **读谱与播放**　手机横屏可放大单行乐谱，边弹边预读。遇到难点，点选小节即可放慢速度试听。
- **校对与标注**　直接在谱面上校音、补音、调整时值，手写练习笔记并导出 PDF。

## 开始练琴

1. 点击「导入曲谱」，先选文件类型，再选择乐谱。导入照片时，勾选属于同一曲谱的图片并点「移到新组」，可分别命名和调整页序。也可选择 MusicXML 试用[音阶示例](tests/scale.musicxml)。
2. 打开曲谱，点选想开始的小节。
3. 点右上角的麦克风图标，选择麦克风或 MIDI 输入，开始弹奏。

乐谱和标注保存在本机，听音时不保存或上传录音。卸载应用或清除站点数据前，请保留乐谱原件并导出重要标注。

识谱适合清晰、水平的钢琴双行谱。复杂节奏和临时变音可能需要手动校对。

## 问题反馈

使用中遇到任何问题，都欢迎[提交 Issue](https://github.com/chnliangxy/scoreflow/issues/new)。AI 会自动收集新提交的 Issue，分析问题并尝试修复。

请尽量写明设备型号、应用版本、复现步骤和预期结果。如果是识谱错误，请注明页码和小节号，附上出错位置的截图，方便对照原谱。

## 连接电钢琴（MIDI）

| 连接 | 使用方法 |
| --- | --- |
| USB MIDI | 将琴的 USB TO HOST 接到手机或电脑，手机需支持 USB 主机模式。五针 DIN 或 TRS MIDI OUT 需经兼容的 MIDI 接口转换为 USB |
| 蓝牙 MIDI | 安卓版可扫描附近的 BLE MIDI 设备。旧版安卓可能需要开启定位。网页版先在系统中连接蓝牙 MIDI，再选择系统提供的输入端口 |
| 系统 MIDI | 选择虚拟键盘、DAW、回环端口等。RTP-MIDI 等网络设备需先在系统或桥接应用中建立会话，并作为 MIDI 输入端口提供给应用 |

## 开发与贡献

参阅[开发指南](docs/development.md)了解 Web 运行、测试和 Android 打包。请向 `develop` 分支提交功能改动。

## 许可与署名

本项目自有代码采用 [MIT 许可证](LICENSE)。第三方依赖及素材保留各自的许可。

钢琴采样来自 Alexander Holm 的 [Salamander Grand Piano V3](https://github.com/sfzinstruments/SalamanderGrandPiano)，按 [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) 署名。项目采用 [Tone.js 示例音源](https://github.com/Tonejs/Tone.js/blob/dev/examples/sampler.html) 的部分 MP3，在播放时变调并应用音量包络。署名文件见 `public/piano/CREDITS.txt`。
