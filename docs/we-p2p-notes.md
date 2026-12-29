# WE P2P 协议与踩坑记录

华为轻量穿戴（Lite Wearable，如 WATCH FIT 4 / Smart Movement S1，屏幕 408×480）与 Android 手机之间通过 **Wear Engine P2P** 点对点通信，不依赖 Wi-Fi / 局域网 / 云端。本文记录实际调通时验证过的细节，省得再踩一遍。

## 1. 手机端（Android）

- 依赖：`implementation 'com.huawei.hms:wearengine:5.0.2.306'`；
- `AndroidManifest.xml` **必须**有 appid（`appid` 来自 AGC → 应用信息，且应用需已开通 Wear Engine）：
  ```xml
  <meta-data android:name="com.huawei.hms.client.appid" android:value="appid=你的APPID" />
  ```
  缺这行/值不对会报 `WearEngineException(12)`；App 包名 + 签名证书 SHA256 需与 AGC 登记一致；
- 权限：蓝牙、附近设备（Android 12+ `BLUETOOTH_SCAN/CONNECT`、`ACCESS_FINE_LOCATION` 视系统版本）等，首次运行由 WE SDK 弹授权；
- 收发要点：
  - `P2pClient.setPeerPackageName(手表应用包名)`、`setPeerFingerPrint(WATCH_FP)`（**在注册接收者 / 每次发送前**都设）；
  - 发包：`Message.Builder().setPayload(bytes).setEnableEncrypt(true)`，`send()` 回调成功码是 `0` 或 `207`，`206` 是 `COMM_FAIL`（多半是指纹或对端未注册）；
  - 回包用 `BandMessage` JSON 组装，和桌面穿戴端复用同一套 `hello / status / prepare / execute / execute_ack` 协议；
  - 发送失败时**不要**清空 device/p2p 会话（否则要重新授权，偶发失败会变永久断）；
  - 回复 >560 字符时手机端同样用 `W1|` 分片（如 status 回复 1088 字节 = 3 片）。

## 2. 手表端（Lite Wearable）

- `requireNative('system.wearengine')`；先读服务版本（实测 `5.0.0.402`）：
  - 版本 ≥ 401：用 `wearengine.subscribeMsg / sendMsg`；
  - 旧版本：退回 `FeatureAbility.sendMsg` / `subscribeMsg`；
  - 每个订阅/发送选项都要带 `bundleName/deviceId/abilityName/message` 等字段；
- 订阅成功的回调**可能没有 data**，只要回调到了就算注册成功；
- **每次订阅前都重新** `setPackageName` 和 `setFingerprint`（先 `setPeerInfo()` 再 `tryRegister()`），否则会 `s0` 订阅失败；
- 订阅注册后主动发 `hello`（`{v:1,type:'hello',id,bandApp,lite:true}`），手机回 `hello-reply`（含 `brand/brandName/vehicleName`）；然后发 `status` 拉车况；
- 收发超时：心跳 20s，超过 65s 无 rx 判离线；另外每 20s 在空闲时自动 `status` 轮询，保持手机端卡槽变化能同步过来。

### 分片格式（双向）

```
W1|<msgId>|<index>|<total>|<chunk>
```

- 发送前把所有非 ASCII 字符转成 `\uXXXX`（1 字符 = 1 字节），再按 `CHUNK = 560` 切；单条最多 24 片；接收端按 `msgId` 收齐后 `JSON.parse`；
- 碎片超过 560 的原因：WE 单帧长度有限，status 回复 ~1.1KB、prepare 回复 ~1.2KB。

## 3. 指纹与权限（最容易踩的坑）

| 项 | 格式 | 说明 |
| --- | --- | --- |
| 手机端 `WATCH_FP` | `手表bundleName_base64(65B 未压缩 EC 公钥)` | 用给 HAP 签名的 `.p12` 里的证书导出公钥；必须是 `04` 开头的 65 字节点，base64 88 字符 |
| 表端 `PHONE_FP` | 手机签名证书 SHA256（**大写 hex、无冒号**） | 小写会导致表→手机不通 |
| 表端 `config.json` → `supportLists` | `手机包名:PHONE_FP` | 同样必须大写；格式 `customizeData` 里 `name=supportLists` |

计算命令见 [setup-huawei-agc.md](setup-huawei-agc.md) 第 4 节。当时排查 `206` 时试过 8 种候选指纹都失败，最后通过表端临时把本机身份回传给手机对比（`startFpProbe`），确认就是 pkg+65 字节公钥这一种。

## 4. 业务消息格式

统一 `{v:1, type, id, ...}`，id 用表端生成（`h/s/p/e/w` 前缀）。表端发送前 `JSON.stringify`。

| type | 方向 | 字段 | 回复 |
| --- | --- | --- | --- |
| `hello` | 表→手机 | `bandApp`, `lite` | `hello-reply`: `brand/brandName/vehicleName/vehicleId/features/...` |
| `status` | 表→手机 | — | `reply`: `status`（`ready`/`cached`/...）、`vehicle { totalKm, electricPercent, fuelPercent }`、`lockState`、`brand`、`brandName`、`vehicleName`、`vehicleId` |
| `prepare` | 表→手机 | `action`、`brand?`、`controlDirection?`、`vehicleId?` | `reply`: `status=confirm` + 36 位 `token`（或 `confirmationRequired:true` 需在表端再点一次确认） |
| `execute` | 表→手机 | `action`, `token`, `compactAck:true`, `supportsWaitingUnlock:true`, `vehicleId?` | `execute_ack`（`status=dispatched`…），手机执行后表端 3s 后再 `status` |
| `car_image` | 表→手机 | `hash`, `index` | `car_image_reply`: `hash/index/total/data`（每片 1400 字符 base64 PNG） |
| `control_icon` | 表→手机 | `hash`, `index` | `control_icon_reply` 同上 |

`status`/`reply` 里与按钮卡槽相关的字段：

- `mapped`：有序动作 id 数组（默认 4 个：如 `lock, climate, trunk, window_open`；手机端可配置成 5 个）；
- `available`：可用动作数组（不在里面的置灰）；
- `controlLabels[id]`：自定义标签（优先）；
- `controlStates[id]`：`loading/unknown` 等置灰态；
- `controlDirections`：方向值（`lock` 动作给 `lock`/`unlock`，其它动作按语义给开/关/模式等）；
- `tapActions`、`controlNotice`、`blocked`：可点击动作、提示语、被拒原因。

表端按钮文案规则（`labelFor`）：`lock` 按方向显示「解锁/上锁」；开关类 `climate/heat/cool/purify/defrost/engine/charge_port/sunroof/sentry/...` 显示「开X/关X」；`window_open→窗全开/关窗`、`window_vent→窗微开/关窗`、`trunk→开后备箱/关后备箱`、`find→寻车`；未识别动作有中文名表，再没有就显示「待验证」。

## 5. 车图（重要结论）

- 手机端 `GalaxyWidgets` 用 `AppWidgetHost.createView()` 把品牌官方 App 的小组件托管渲染，再从 `layout_content` 容器里 `CarImage.extractResult()` 抽图（去背、裁边、分档压缩成 PNG base64 分片），所以车图天然跟着车型走；
- **但 Lite Wearable 的 `image` 组件只认编译期打进 HAP 的本地资源**：我们实测过把 `src` 动态绑成 `data:image/png;base64,...`（p56 探测包），表盘完全没变化；文档也只写了 PNG/JPG 路径并在编译期转位图；
- 所以表端采用「本地预置图 + 按 `brand` 选图」：`CAR_IMAGE_MAP = { qiyuan: '/common/images/car.png' }`，`car.png` 是从自己手机端组件截图抠出来的 Q05 2025 经典款。换车型时把对应图放进 `common/images/` 并加一行映射、重新打包即可；
- 手机端目前对 WE 会话（`HUAWEI_WE`）会下发完整版 `carImageHash/carImageChunks`，但对 `velaLiteSession`（仅 VELA 传输）才用小图，所以表端没走 `car_image` 请求；如将来要接，需把手机端 `carImageForWear(true)` 也用于 WE 会话。

## 6. 工程/构建上的坑

- **hvigor `safe-delete` 守卫**：单次删除 >50 个文件会报 `SAFE_DELETE_BULK_CONFIRM_REQUIRED`。清理 `entry/build`、`.hvigor/report` 后再编译即可；
- **不要把 `.bak` 放在 `entry/src/main/js/MainAbility/pages/` 下**：Lite JS 编译器会把目录里所有文件打进资源，导致构建报错，备份请放工程外；
- hvigor 直接产出的 `entry-default-unsigned.bin` 没有签名、`apiVersion` 也偏高（适配 S1/FIT 4 需要 18），所以要用 `tools/package-hap.py` 改 `apiVersion` 再用 `hap-sign-tool.jar` 签名并封装成 HAP；
- 屏幕分辨率：S1 / WATCH FIT 4 是 **408×480**，不是 466×466；本工程所有坐标（`refreshTiles` 里的 `[30,194] [208,194] [30,262] [208,262]` 等）都按 408×480 写死；
- 应用图标：轻量穿戴桌面显示原始图标，不做圆形裁切，需要自己画**透明角的正圆图标**（见 `tools/gen-icon.py`），并同步更新 `AppScope/resources/base/media/app_icon.png`、`entry/src/main/resources/base/media/icon.png`、`icon_small.png`。
