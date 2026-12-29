# 分发给朋友使用（对方不需要再申请 Wear Engine）

Wear Engine 审核只跟**开发者账号下的应用（APP ID + 签名证书）**绑定，不是每个用户都要审。
所以只要别人装的是**用你的 APP ID 和签名证书打出来的 APK + HAP**，他们就不需要再注册开发者账号、也不用各自等 WE 审核。

> 前提：你的 Wear Engine 服务已经审批通过，并且手机端 APK、手表端 HAP 都是同一套账号/证书签出来的。
> 本方案只适合**小范围、可信的朋友圈**（上限 100 台设备），不适合公开传播。

---

## 一、三条路怎么选

| 方式 | 要审核吗 | 适合人数 | 说明 |
| --- | --- | --- | --- |
| **A. 调试签名 + 设备白名单**（推荐） | 不需要 | 一个账号累计 100 台 | 每加一个人，把他的手表 UDID 加进 AGC 设备列表，重签一次 HAP 即可；Lite Wearable 用「应用调测助手」安装，最稳 |
| **B. 指定设备发布**（原内部测试） | 不需要 | 100 台 | 用**发布证书 + 发布 Profile** 勾选设备，包放自己服务器/网盘分发；手机 APK 支持，手表端能否用要 在 AGC 里确认是否支持轻量穿戴设备 |
| **C. 正式上架 AppGallery** | 应用市场审核 | 所有公众 | 陌生人的唯一正规分发方式，需要发布签名、隐私政策、软著/电子版权、APP 备案，且按本项目手机端现状通过概率低，不建议 |

下面只展开 **方式 A**，这也是我们实测走通的方式。

---

## 二、方式 A：你（开发者）要做的事

### 1. 收朋友的手表 UDID

让朋友在他手机上：

1. 安装华为 **运动健康** 和 **应用调测助手**（华为应用市场可下）；
2. 运动健康里配对手表；
3. 打开「应用调测助手」→ 切到 **Lite Wearable** 页签 → 点「连接设备」；
4. 页面上会显示手表的 **UDID**（64 位字母数字），复制发给你（截图也行）。

> 注意是**手表**的 UDID，不是手机的。

### 2. 在 AGC 添加设备

1. 登录 [AppGallery Connect](https://developer.huawei.com/consumer/cn/service/josp/agc/index.html) 或 HarmonyOS 开发者中心；
2. 进入 **「证书、APP ID 和 Profile」→ 设备**；
3. 点「添加设备」，类型选智能手表/运动手表，名称备注成朋友名字，粘贴 UDID，提交；
4. 重复添加所有人。

限制：**一个账号一年最多 100 台设备**；被删过的设备当年重新添加仍占名额。

### 3. 更新调试 Profile

1. 进入 **「证书、APP ID 和 Profile」→ Profile**；
2. 找到你为这个应用申请的调试 Profile，点「编辑/修改」（没有就新建：类型选 **调试**，选你的调试证书）；
3. 在「选择设备」里把新加的朋友设备全部勾上；
4. 提交并下载新的 `.p7b` 文件。

### 4. 重签 HAP

签名证书（`.p12` / 调试证书 `.cer`）和别名/密码**保持你仓库里现在这套不要换**，只换 Profile：

```bash
# 1）在 watch 工程目录重新编译
export DEVECO_SDK_HOME="C:/Program Files/Huawei/DevEco Studio/sdk"
export JAVA_HOME="<你的 JDK 路径>"
export PATH="<node 路径>:$JAVA_HOME/bin:$PATH"
"C:/Program Files/Huawei/DevEco Studio/tools/hvigor/bin/hvigorw.bat" \
  --no-daemon --mode module -p module=entry@default -p product=default -p buildMode=debug assembleHap

# 2）回到仓库根目录，用新的 p7b 签名打包
python tools/package-hap.py dist/watchcarcontrol.hap
```

`tools/signing.properties` 里对应的值：

```properties
SIGN_PROFILE_P7B=C:/path/to/你的新调试profile.p7b
# 其余 SIGN_KEYSTORE_P12 / SIGN_KEY_ALIAS / SIGN_KEY_PWD / SIGN_APP_CERT_CER 保持原样
```

> 为什么不能换证书：手机端 `WATCH_FP`、表端 `PHONE_FP`、`config.json` 的 `supportLists` 都是按证书算的，换证书三处全变、手机 APK 也得重装。

### 5. 发给朋友的文件

- **手机 APK**：你现在用的这个（WE 版，APP ID 是你的、证书是你的）；
- **手表 HAP**：上一步重签出来的；
- 下面是「三、朋友要做的步骤」，直接转给他。

---

## 三、方式 A：朋友要做的步骤

1. **装手机 APK**：允许「未知来源应用」后安装，打开后同意蓝牙/附近设备/通知权限；保持「口袋车控」在后台，并在系统设置里把它和「运动健康」加进电池白名单 / 允许自启动（ColorOS 等系统尤其要做）。
2. **放 HAP 到手机**：用数据线连电脑选「传输文件」，或直接在手机文件管理里新建 `/sdcard/haps/` 目录，把 HAP 复制进去（目录名必须是 `haps`）。
3. **装到手表**：确认运动健康里手机已连着手表 → 打开「应用调测助手」→ Lite Wearable 页签 → 连接设备 → 「应用管理」→ 选择刚才那个 HAP → 安装。
4. **连接使用**：手表桌面打开「腕上车控」→ 手机打开「口袋车控」并保持屏幕亮着；手表顶部状态变绿「蓝牙已连接」即握手成功。首次可能要等几秒或点一下「同步」。

---

## 四、常见问题

- **调测助手安装失败：40 配置文件格式错误**：Profile 或包里的 API 版本不对；本仓库 `tools/package-hap.py` 已把 apiVersion 改成 18，确认用的是它签出来的包。
- **手表装不上 / 提示签名不对**：HAP 不是用包含这台手表 UDID 的 Profile 重签的，回到第二章节第 2–4 步检查。
- **手表连不上手机**：
  - 手机发消息返回 `206`：检查你的 `WATCH_FP`（手机端 APK 里的）是否和当前手表签名证书匹配；
  - 表端能发不能收：`PHONE_FP` 和 `supportLists` 必须是**大写**无冒号的证书 SHA256；
  - 杀掉后台就断：给「口袋车控」加电池白名单，并在应用权限里允许自启动/后台运行。
- **以后更新 HAP 要不要让朋友重新加 UDID/重装 APK？** 只要不加新人、不换证书/包名/APP ID：朋友直接拷新 HAP 覆盖安装即可，手机 APK 不用重装；加新人就重新生成一次 Profile 再重签。
- **Profile / 调试证书到期**：续期用同一把 `.p12`，指纹不变，只要把新 Profile 重签一次所有朋友的 HAP；已装的应用在到期后仍能继续运行。

---

## 五、边界与注意事项

- 别人装的是**你的签名包**，用的是你的 APP ID 和开发者账号额度；只给信任的人，不要上传到公开网盘、Releases 或群文件大范围传播。
- 车控涉及真实车辆，请让朋友确认已安装对应品牌的官方 App 并完成车主绑定，风险自负。
- 如果以后人数超过 100 或想面向陌生人，只能走「正式上架 AppGallery」：需要发布证书/Profile、隐私政策、软著/电子版权、APP 备案、应用市场审核，并解决穿戴应用配套手机端多系统适配等问题。

参考：[docs/setup-huawei-agc.md](setup-huawei-agc.md)（账号、证书、Profile 申请、指纹计算）、华为官方「注册设备 / 申请调试 Profile / 指定设备发布」文档。
