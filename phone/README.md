# 手机端（Android）说明

表端走的是 Wear Engine P2P 通道，对端需要是一个**在 AGC 注册并开通 Wear Engine 的 Android 应用**。本仓库**不含**手机端源码：上游是开源的 [pocket-car-control](https://github.com/zjs215/pocket-car-control)（Apache License 2.0，「口袋车控 / 腕上车控」），我们在它的一个 fork 上增加了 WE 蓝牙桥接。原因：

- 上游代码量大（Android 工程 12MB+ 源码、还有品牌适配包与签名脚本），且遵循 Apache-2.0 需要保留完整 LICENSE / NOTICE；
- 上游原版支持的是小米/华为鸿蒙 2–4/OPPO/vivo/Zepp 等传统穿戴通道，WE P2P 是新增通道，改动集中在少数文件，适合以「fork + 说明」方式共享。

## 怎么获得可编译的手机端

1. `git clone https://github.com/zjs215/pocket-car-control`，按它 README 准备构建环境（`.local/` 里的配套资源由它的 `scripts/prepare.ps1` 生成）；
2. 按下表合入 WE 桥接改动（或者等作者把这个通道合并进上游后直接拉最新）；
3. 用你自己的 AGC appid 与签名证书打包。

## WE 桥接改动点（相对上游）

| 文件 | 改了什么 | 你要填什么 |
| --- | --- | --- |
| `android/app/build.gradle` | 新增 `-PweBuild` 开关；`weBuild=true` 时 `applicationId` 用 WE 专用包名、`manifestPlaceholders` 注入 `weAppId`、签名用 `signingConfigs.wePair`；新增依赖 `implementation 'com.huawei.hms:wearengine:5.0.2.306'` | `weAppId` 换成你的 AGC APP ID；`wePair` 的 keystore 路径/密码换成你自己的 `.p12`（别把密码提交进仓库）；`applicationId` 可改成你自己的包名 |
| `android/app/src/main/AndroidManifest.xml` | 增加 `<meta-data android:name="com.huawei.hms.client.appid" android:value="appid=${weAppId}" />`、WE/蓝牙/附近设备权限与组件声明 | `weAppId` 由 gradle placeholder 注入 |
| `.../phone/HuaweiWearLink.java`（新增） | WE 桥接核心：`HiWear` 初始化、`AuthClient` 鉴权、`DeviceClient` 选设备、`P2pClient` 收发；与表端一致的 `W1\|id\|idx\|total\|chunk` 分片；把收到的帧交给 `GarageApp` 处理，把 `link.send(session, text, …)` 经 WE 发出；`Message.Builder().setPayload(bytes).setEnableEncrypt(true)`，成功码 `0/207`、`206=COMM_FAIL` | 顶部常量 `WATCH_PKG`（手表 bundleName）、`WATCH_FP`（`手表包名_base64(65B EC 公钥)`）；调试用的 `startFpProbe / runDiagnose / enqueueProbe` 可以删 |
| `ModuleRegistry.java`、`WearLink.java`、`WearableCardModel.java`、`WearDeviceMode.java`、`WearVersionTracker.java`、`ActionRouter.java` | 把 `HUAWEI_WE` 作为一种穿戴传输接入、会话模型复用原穿戴会话 | 无需额外配置 |

因为复用了上游原有的 `BandMessage / WearTransport`，表端拿到的 `hello / status / prepare / execute / execute_ack / car_image / control_icon` 响应格式和上游其它穿戴端完全一致 —— 这也是为什么车况解析、卡槽按钮（`mapped / available / controlLabels / controlStates / controlDirections`）能直接工作。

## 构建

环境：JDK 17+（实测 JDK 21）、Android SDK 36、Gradle 8.x（实测 8.13）。

```bash
cd android
gradle -PweBuild=true assembleDebug
# 产物：android/app/build/outputs/apk/debug/app-debug.apk
```

## 手机端与表端的配置对应关系

| 手机端 | 表端 | 必须一致 |
| --- | --- | --- |
| `HuaweiWearLink.WATCH_PKG` / `WATCH_FP` | `index.js` 的 `PHONE_PKG` / `PHONE_FP`（指纹） | 手表 bundleName 与公钥指纹 |
| `wePair` 签名证书 SHA256 | `index.js` 的 `PHONE_FP` 和 `config.json` 的 `supportLists`（**大写**） | 手机证书指纹 |
| AGC appid、应用包名、证书指纹 | — | 三者必须与 AGC 里登记的一致 |

指纹计算方法见仓库根目录 `tools/get-fingerprints.sh` 与 `docs/setup-huawei-agc.md` 第 4 节。

## 使用注意

- 第一次使用手机端时，WE 会弹出蓝牙/附近设备授权，以及「允许 xx 发现/连接手表」类弹窗，全部允许；
- 手机上要安装并登录好 **HMS Core**，手表的「华为运动健康」里保持与手表配对；
- 国产 ROM（ColorOS / OriginOS / HyperOS 等）建议把「口袋车控」加入**电池白名单 / 允许后台活动 / 自启动**，否则息屏后 WE 会话可能被冻结导致表端 65s 判离线；
- 手机端切换新能源/燃油等不同车辆后，表端 `status` 轮询会同步到新的车况与卡槽按钮（最多 20s）；
- 车图在手机上是 `GalaxyWidgets` 从官方小组件实时截取的；表端受 Lite Wearable 限制只能用本地预置图，见 `docs/we-p2p-notes.md` 第 5 节。

## License

手机端及其修改遵循上游 **Apache License 2.0**；再分发时请保留上游的 `LICENSE`、`NOTICE` / `THIRD_PARTY_NOTICES.md` 与版权声明。本目录下的说明文本同为 Apache-2.0。
