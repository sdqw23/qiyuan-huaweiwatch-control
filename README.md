# 腕上车控 · qiyuan-watch-control

在 **华为轻量穿戴手表（Lite Wearable，HarmonyOS，如 HUAWEI WATCH FIT 4 / Smart Movement S1）** 上，通过 **Wear Engine P2P 蓝牙直连** 控制汽车的纯本地方案：不经过 Wi-Fi / 局域网 / 云端，手机端（Android）与手表端直接点对点收发消息。

> 非官方项目，与华为、长安启源及任何车企无关；仅供个人学习与自用，车控操作风险自负。
>
> 📮 **想直接借用我的测试包（不用自己申请 Wear Engine 审核）**：发邮件到 **2310578821 # qq.com**（把 # 换成 @ 就是邮箱，中间不要留空格），标题注明「腕上车控试用」，正文附上你手表的 UDID（获取方法见 [docs/distribute-to-friends.md](docs/distribute-to-friends.md)），我把设备加进调试 Profile 白名单后重签 HAP，连同手机 APK 一起发你。名额有限（每个华为账号每年最多 100 台设备），仅限个人自用、可信的朋友，感谢理解。

![手表界面](docs/images/watch-ui.jpg)

## 特性

- **蓝牙直连**：手机端用 Wear Engine `P2pClient`，手表端用系统 `system.wearengine`（`subscribeMsg/sendMsg`），户外无网络也能用
- **车况**：续航（km）、电量（%）、锁车状态、车辆名称，20 秒心跳 + 65 秒离线判定，20 秒自动轮询
- **解锁 / 锁车**：`prepare → confirm(token) → execute → execute_ack` 两步确认流程，破坏性操作需二次点击确认
- **卡槽按钮同步**：按钮完全跟随手机端配置（`mapped / available / controlLabels / controlStates / controlDirections`），自动生成「解锁/上锁」「开/关空调」「开后备箱」「窗全开/关窗」等文案与方向，不可用时置灰，槽位数 4 或 5 自适应
- **轻量穿戴 UI**：408×480 浅色卡片风，2×2 卡槽 + 胶囊按钮，动态图标
- **分片传输**：`W1|id|idx|total|chunk` 自定义分片（560 字符/片），解决 WE 单帧长度限制

## 架构

```
┌──────────────────────────┐        Wear Engine P2P         ┌──────────────────────────┐
│ 手表 App (本仓库 watch/) │  ── sendMsg / subscribeMsg ──▶ │ 手机端「口袋车控」WE 版   │
│  Lite Wearable JS        │  ◀── 分片 JSON 回复 ─────────  │  (Android, 见 phone/)     │
└──────────────────────────┘                                └────────────┬─────────────┘
                                                                         │ 读取官方小组件 / 车控接口
                                                                         ▼
                                                              ┌──────────────────────────┐
                                                              │ 品牌官方 App（如长安启源）│
                                                              └──────────────────────────┘
```

协议（JSON，`v:1`）：

| 方向 | type | 说明 |
| --- | --- | --- |
| 表→手机 | `hello` | 握手，手机回 `hello-reply`（含 brand/brandName/vehicleName） |
| 表→手机 | `status` | 查询车况，手机回 `reply` |
| 表→手机 | `prepare` | `{action, brand?, controlDirection?, vehicleId?}`，手机回 `reply`（可能带 36 位 `token`，或 `confirmationRequired` 需二次确认） |
| 表→手机 | `execute` | `{action, token, compactAck:true, supportsWaitingUnlock:true}`，手机回 `execute_ack` |

`reply` 中与表端 UI 相关的字段：`status`（ready/cached/…）、`brand`、`brandName`、`vehicleName`、`vehicleId`、`lockState`、`vehicle.totalKm`、`vehicle.electricPercent`(或 `fuelPercent`)、`mapped`（有序槽位动作 id）、`available`、`controlLabels`、`controlStates`、`controlDirections`、`tapActions`、`controlNotice`。完整字段说明见 [docs/we-p2p-notes.md](docs/we-p2p-notes.md)。

## 目录结构

```
qiyuan-watch-control/
├─ watch/                         # HarmonyOS 轻量穿戴工程（DevEco Studio 直接打开）
│  ├─ AppScope/                   # 应用名、图标、bundleName
│  ├─ entry/src/main/
│  │  ├─ config.json              # module 配置（含 supportLists 手机端白名单）
│  │  ├─ js/MainAbility/pages/index/   # index.js / index.hml / index.css 全部界面与逻辑
│  │  └─ resources/base/media/    # 应用图标
│  └─ build-profile.json5 …
├─ phone/README.md                # 手机端说明（基于 pocket-car-control 的 Apache-2.0 fork）
├─ docs/
│  ├─ setup-huawei-agc.md         # 华为开发者平台配置、证书申请、指纹计算、过期重签
│  ├─ distribute-to-friends.md    # 分发给朋友（免对方 WE 审核）：UDID 白名单 + 重签 HAP
│  ├─ we-p2p-notes.md             # 协议细节与踩坑记录
│  └─ images/
├─ tools/
│  ├─ package-hap.py              # 把 hvigor 产物改成 apiVersion 18 并用你的证书签名成 HAP
│  ├─ get-fingerprints.sh         # 一键算出手机/手表两端要填的指纹
│  ├─ signing.properties.example  # 签名参数模板（复制为 signing.properties，不入库）
│  └─ gen-icon.py                 # 生成圆形应用图标
├─ LICENSE                        # MIT（watch 部分）；phone/ 上游为 Apache-2.0
└─ README.md
```

## 联系与借用测试

- 作者邮箱：**2310578821 # qq.com**（把 # 换成 @ 就是邮箱，中间不要留空格）（GitHub 账号 [sdqw23](https://github.com/sdqw23)）
- 想试用但不想自己走华为开发者认证 + Wear Engine 审核的，把**手表 UDID** 发到上面的邮箱，我加白名单重签后把 APK + HAP 发给你；具体要提供什么、怎么拿 UDID 见 [docs/distribute-to-friends.md](docs/distribute-to-friends.md)。
- 发现 bug、想加车型车图、或想一起改进，也欢迎直接发邮件或提 Issue。

## 你需要自己准备的东西

本仓库**不包含任何签名证书、私钥、华为 appid 或他人指纹**，clone 下来后必须换成你自己的：

| 项目 | 从哪来 |
| --- | --- |
| 华为开发者账号 + AGC 应用（appid） | 见 [docs/setup-huawei-agc.md](docs/setup-huawei-agc.md)，免费，个人实名即可 |
| 手表端签名（.p12/.cer/.p7b） | DevEco Studio「自动签名」一键生成，或 AGC 手动建调试证书/Profile |
| 手表端 app 的 `bundleName` | 改成你自己的（默认占位 `com.example.watchcarcontrol`） |
| 手机端 App | 见 [phone/README.md](phone/README.md)：fork [pocket-car-control](https://github.com/)（Apache-2.0）并合入 WE 蓝牙桥接改动，自签打包 |
| 车辆图片 `car.png` | 从你自己手机端官方小组件截图抠图替换（默认那张为示例） |

## 快速开始

### 0. 先明确两条互相信任的"指纹"

WE P2P 要求两端各自声明对方身份，格式不同，**必须严格一致**：

| 填在哪 | 变量 | 值 |
| --- | --- | --- |
| 手机端 `HuaweiWearLink.java` | `WATCH_FP` | `手表bundleName + "_" + base64(手表签名证书的 65 字节未压缩 EC 公钥)` |
| 表端 `index.js` | `PHONE_PKG` | 手机 App 的包名 |
| 表端 `index.js` 的 `PHONE_FP` | `PHONE_FP` | 手机签名证书 **SHA256 大写 hex（无冒号）** |
| 表端 `entry/src/main/config.json` | `supportLists` | `手机包名:证书SHA256大写`（与上面同一串，**大小写必须一致**） |

算这两个值（把 p12 路径/别名/密码换成你自己的）：

```bash
KEYTOOL="E:/hmos-sdk/jre/jdk-21.0.13.1+2-jre/bin/keytool.exe" \
WATCH_P12=你的表端签名.p12 WATCH_ALIAS=别名 WATCH_PWD=密码 \
PHONE_P12=你的手机端签名.p12 PHONE_ALIAS=别名 PHONE_PWD=密码 \
bash tools/get-fingerprints.sh
```

脚本输出 `WATCH_FP=<手表bundleName>_xxxx`、`PHONE_FP=XXXX`，直接粘贴到上表对应位置即可。手工命令与原理见 [docs/setup-huawei-agc.md](docs/setup-huawei-agc.md)。

### 1. 手机端

见 [phone/README.md](phone/README.md)。简要：

1. Fork 上游（Apache-2.0）并合入 `phone/` 里列出的 WE 桥接改动；
2. 在 `android/app/build.gradle` 填你的 AGC `weAppId`（`-PweBuild=true` 时生效）；
3. 在 `HuaweiWearLink.java` 填 `WATCH_FP`；
4. `gradle -PweBuild=true assembleDebug`，安装 APK，并在 AGC 开通 Wear Engine 服务、给应用授予蓝牙/附近设备权限。

### 2. 手表端

1. 用 DevEco Studio 打开 `watch/`；
2. 改 3 处占位符：`watch/AppScope/app.json5` 和 `watch/entry/src/main/config.json` 的 `bundleName`、`index.js` 的 `PHONE_PKG/PHONE_FP`、`config.json` 的 `supportLists`；
3. 打开 `File → Project Structure → Signing Configs`，登录华为账号勾选 **Automatically generate signature**（会生成调试证书/Profile）；
4. 把生成的 `.p12/.cer/.p7b` 路径与密码填进 `tools/signing.properties`（模板见 `signing.properties.example`）；
5. 编译并签名打包：

```bash
# 在 watch/ 目录（或任意目录，把工程路径带上）
export DEVECO_SDK_HOME="C:/Program Files/Huawei/DevEco Studio/sdk"
export JAVA_HOME="<你的 JDK 路径>"
export PATH="<node 路径>:$JAVA_HOME/bin:$PATH"
"C:/Program Files/Huawei/DevEco Studio/tools/hvigor/bin/hvigorw.bat" \
  --no-daemon --mode module -p module=entry@default -p product=default -p buildMode=debug assembleHap

# 回到仓库根目录，签名并打成 HAP（默认把 apiVersion 改成 18，适配 S1/FIT 4）
python tools/package-hap.py dist/watchcarcontrol.hap
```

6. 安装到手表：把 HAP 拷到手机 `/sdcard/haps/`，用手机上的「应用调测助手」→ Lite Wearable → 应用管理 → 选择 HAP 安装（Lite Wearable 不支持 hdc 直连；详细步骤和给别人用的方法见 [docs/distribute-to-friends.md](docs/distribute-to-friends.md)）。

> 为什么还要 `package-hap.py`：hvigor 在 Lite Wearable 下产出的是未签名 `entry-default-unsigned.bin`，且默认 `apiVersion` 偏高；脚本把 `config.json` 的 `apiVersion` 改成 18、再用 `hap-sign-tool.jar` 以调试证书签名封装成 HAP。

### 3. 第一次连接

手机端打开 App → 保持屏幕亮着 → 手表打开「腕上车控」→ 状态栏变绿「蓝牙已连接」即握手成功（`hello → hello-reply`）。首次可能需要在手机端同意蓝牙/附近设备权限。

## 常见问题

- **手机端报 `WearEngineException(12)`**：`AndroidManifest.xml` 少了 `<meta-data android:name="com.huawei.hms.client.appid" android:value="appid=你的APPID"/>`，或 AGC 未开通 Wear Engine。
- **手机发送返回 `206`（COMM_FAIL）**：`WATCH_FP` 不对。必须是 `手表bundleName + "_" + base64(65 字节未压缩 EC 公钥)`，注意不是证书 SHA256；且 p12 必须是**实际给 HAP 签名**的那把钥匙。
- **表端发的消息手机收不到**：`PHONE_FP` 和 `supportLists` 里的 SHA256 必须是**大写**、无冒号，且与手机 APK 实际签名证书一致；`supportLists` 格式是 `包名:SHA256`。
- **表端 `rx0 tx1 s0` / 订阅失败**：WE 服务版本 ≥ 401 走 `wearengine.subscribeMsg/sendMsg`，本工程已按版本自动分流；每次订阅前都重新 `setPackageName / setFingerprint`。
- **车图不会随手机端变**：Lite Wearable 的 `image` 只渲染编译期打进 HAP 的图片（实测运行时 data URI 不生效）。本工程按 `brand` 从本地映射表选图（`CAR_IMAGE_MAP`），换车型需要把对应车图放进 `common/images/` 并在映射表加一行。
- **证书/Profile 过期**：已装的应用继续能用，只是不能重签新包；续期步骤见 [docs/setup-huawei-agc.md](docs/setup-huawei-agc.md) 最后一节。

## 免责声明

- 本项目为个人自用研究，**与华为、长安启源及任何汽车厂商无关**，未获其授权或认可。
- 车辆控制涉及安全，请在确保安全的环境下使用；因使用本项目造成的任何损失由使用者自行承担。
- 仓库内示例车图取自我自己的手机端组件截图，相关商标与素材权利归原权利人所有；开源分发前请自行替换为你自己的素材。

## License

- `watch/`、`tools/`、`docs/`：MIT，见 [LICENSE](LICENSE)。
- 手机端基于 [pocket-car-control](phone/README.md)（Apache License 2.0）；相关修改同样以 Apache-2.0 提供。
