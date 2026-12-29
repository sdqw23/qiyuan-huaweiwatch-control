# 华为开发者平台（AGC）配置与证书

只有当你**想自己从头再打一份包**时才需要做这些；只是想了解原理可以直接看 [we-p2p-notes.md](we-p2p-notes.md)。全部免费，个人实名账号即可。

## 1. 注册与创建应用

1. 打开 [华为开发者联盟](https://developer.huawei.com/consumer/cn/) 注册账号并完成实名认证。
2. 进入 [AppGallery Connect](https://developer.huawei.com/) → 我的项目 → 新建项目。
3. 在项目里**添加应用**：
   - 平台选 **Android**，包名填手机端最终 `applicationId`（本 fork 默认 `com.otrong.wephonetest`，建议改成你自己的，如 `com.example.wephone`）；
   - 按页面提示填写签名证书的 SHA256 指纹（即下文算出来的 `PHONE_FP`，可后补）。
4. 记下应用的 **APP ID**（一串数字，如 `123456789`），后面要填到手机端 `android/app/build.gradle` 的 `weAppId`。
5. 在项目/应用菜单里找到 **Wear Engine** 服务并**开通**（不同时期菜单名可能在「能力接入 / 构建 / 增长」下；未开通时手机端会抛 `WearEngineException(12)` 或 P2P 不可用）。

> 表端（手表 App）用的是系统能力 `system.wearengine`，不需要单独申请 appid，但需要一份**调试证书 + 调试 Profile** 才能签名安装。

## 2. 手机端签名（Android）

- 任意自建 keystore（Android Studio 或 `keytool`）都可以，只要和 AGC 应用里登记的 SHA256 一致；
- 本 fork 的 `wePair` 配置读的是仓库根目录 `.local/wephone.p12`（**不入库**），密码写在 `android/app/build.gradle` 的 `signingConfigs.wePair` 里，请改成你自己的路径与密码；
- 它的证书 SHA256（大写、去冒号）就是表端要填的 `PHONE_FP`。

## 3. 表端签名（HarmonyOS 轻量穿戴）

### 方式 A：DevEco Studio 自动签名（推荐新手）

1. 用 DevEco Studio 打开 `watch/`；
2. 先把 `watch/AppScope/app.json5` 和 `watch/entry/src/main/config.json` 的 `bundleName` 改成你自己的**唯一包名**（如 `com.yourname.watchcarcontrol`）；
3. `File → Project Structure → Signing Configs` → 登录华为账号 → 勾选 **Automatically generate signature**；
4. DevEco 会为这个包名自动在 AGC 创建 HarmonyOS 应用、调试证书和调试 Profile，并生成 `.p12 / .cer / .p7b`（通常保存在用户目录 `.ohos/config/` 下，文件名含包名）；
5. 把这三个文件的路径、别名、密码填进 `tools/signing.properties`。

### 方式 B：手动在 AGC 申请（我们实测的方式）

1. 生成密钥和 CSR（EC P-256）：
   ```bash
   keytool -genkeypair -alias mywatch -keyalg EC -groupname secp256r1 -sigalg SHA256withECDSA \
     -dname "CN=mywatch" -storetype PKCS12 -keystore watch.p12 -storepass 你的密码 -keypass 你的密码 -validity 3650
   keytool -certreq -alias mywatch -keystore watch.p12 -storepass 你的密码 -file watch.csr
   ```
2. AGC → 你的项目 → **证书、APP ID 和 Profile** → 证书 → 新增证书（调试）→ 上传 `watch.csr` → 下载 `.cer`；
3. 同一页面 → Profile → 新增 Profile（调试）→ 选刚建的证书、选对应应用、按提示添加调试设备（手表 UDID，可用 `hdc shell bm get --udid` 或 DevEco 读取）→ 下载 `.p7b`；
4. 填进 `tools/signing.properties`，打包时 `python tools/package-hap.py` 会把未签名 BIN 重新签名成 HAP。

## 4. 计算两端指纹（关键）

两端的"指纹"格式完全不同，填错会一直 `206` 或表端消息发不出去：

| 名称 | 含义 | 填到哪 |
| --- | --- | --- |
| `WATCH_FP` | `手表bundleName + "_" + base64(65 字节未压缩 EC 公钥)` | 手机端 `HuaweiWearLink.java` 的 `WATCH_FP` |
| `PHONE_FP` | 手机签名证书 **SHA256 大写 hex（无冒号）** | 表端 `index.js` 的 `PHONE_FP` |
| `supportLists` | `手机包名:PHONE_FP`（同一串，**必须大写**） | 表端 `entry/src/main/config.json` |

一键脚本（Git Bash / macOS / Linux）：

```bash
KEYTOOL="<你的 JDK>/bin/keytool" \
WATCH_P12=watch.p12 WATCH_ALIAS=mywatch WATCH_PWD=你的密码 \
PHONE_P12=.local/wephone.p12 PHONE_ALIAS=wephone PHONE_PWD=你的密码 \
bash tools/get-fingerprints.sh
```

手工命令（等价）：

```bash
# 手表公钥（注意用的是给 HAP 签名的那把 p12 的证书，不是别的 .cer）
keytool -exportcert -rfc -alias mywatch -keystore watch.p12 -storepass 你的密码 > watch.pem
openssl x509 -in watch.pem -pubkey -noout \
  | openssl pkey -pubin -outform der | tail -c 65 | base64 | tr -d '\r\n'

# 手机证书 SHA256
keytool -list -v -alias wephone -keystore wephone.p12 -storepass 你的密码 | grep SHA256
# 把输出里的冒号去掉、转大写
```

> 实测：`WATCH_FP` 取的是 **p12 里密钥对应证书**的 P-256 公钥（65 字节，04 开头），不是 Profile 链上那张 P-384 的 `.cer`；手机端包名必须与手表实际 `bundleName` 一致。

## 5. 过期了怎么办？

- 调试证书 / 调试 Profile 在 AGC 页面都有到期时间。**过期不会影响已经装在表上的 App**（照常运行），只是不能拿它重签新包；
- 到期后重新下载或新建证书/Profile 即可。**不需要改任何业务代码**，也不必关心是否重新编译（hvigor 重编结果一样）；必须做的只有一步：用新证书重新执行
  ```bash
  python tools/package-hap.py dist/watchcarcontrol.hap
  ```
  再 `hdc install -r` 覆盖安装；
- **续期时尽量继续用同一把 p12 / 同一份 CSR**：这样证书里的公钥不变，`WATCH_FP`、`PHONE_FP`、`supportLists` 全都不用动，手机端也无需重装。只有换了新密钥，才需要按第 4 节重算指纹、两端一起更新并重装；
- 手机端 APK 同理：换了签名 keystore 就要把表端 `PHONE_FP` 和 `supportLists` 改掉。
