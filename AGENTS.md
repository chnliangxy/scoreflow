# Android 更新交付

每次完成应用功能更新或修复后，运行 `npm run release:android` 打包并校验下载服务。在回复中提供手机可点击的 APK 下载链接，注明需要连接同一局域网和链接失效时间。保持下载服务运行至自动过期。

# 双端同步

主要功能与识谱修复同时检查 Android 和相邻的「自由钢琴谱小程序」工程，尽量同步实现，并注明平台差异。版本号以本工程 package.json 为准，同步 AndroidManifest.xml 并递增 versionCode。小程序构建时使用相同版本号并追加 -wx。
