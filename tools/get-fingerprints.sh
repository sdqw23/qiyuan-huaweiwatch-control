#!/usr/bin/env bash
# 计算 WE P2P 需要的两个"指纹"。在 Git Bash(macOS/Linux 同理) 里运行：
#
#   WATCH_P12=你的表端签名.p12 WATCH_ALIAS=别名 WATCH_PWD=密码 \
#   PHONE_P12=手机端签名.p12 PHONE_ALIAS=别名 PHONE_PWD=密码 \
#   bash tools/get-fingerprints.sh
#
# 输出：
#   WATCH_PUB_B64       表端证书的 EC 公钥（65 字节未压缩点）base64
#   WATCH_FP            手机端 HuaweiWearLink.WATCH_FP 要填的值 = 手表包名 + "_" + WATCH_PUB_B64
#   PHONE_FP            表端 index.js PHONE_FP 与 config.json supportLists 要填的证书部分（SHA256 大写）
#
# 依赖：keytool（JDK 自带）、openssl、base64
set -euo pipefail

: "${WATCH_P12:?需要 WATCH_P12}" "${WATCH_ALIAS:?需要 WATCH_ALIAS}" "${WATCH_PWD:?需要 WATCH_PWD}"
: "${PHONE_P12:?需要 PHONE_P12}" "${PHONE_ALIAS:?需要 PHONE_ALIAS}" "${PHONE_PWD:?需要 PHONE_PWD}"

KEYTOOL="${KEYTOOL:-keytool}"

# 1) 表端公钥：导出 PEM 证书 -> SPKI DER -> 取最后 65 字节（04||X||Y）
PEM="$(mktemp)"
trap 'rm -f "$PEM"' EXIT
"$KEYTOOL" -exportcert -rfc -alias "$WATCH_ALIAS" -keystore "$WATCH_P12" -storepass "$WATCH_PWD" > "$PEM" 2>/dev/null
WATCH_PUB_B64="$(openssl x509 -in "$PEM" -pubkey -noout \
  | openssl pkey -pubin -outform der \
  | tail -c 65 | base64 | tr -d '\r\n')"

# 2) 手机端证书 SHA256：去掉冒号并转大写
PHONE_FP="$("$KEYTOOL" -list -v -alias "$PHONE_ALIAS" -keystore "$PHONE_P12" -storepass "$PHONE_PWD" 2>/dev/null \
  | grep -m1 -i 'SHA256:' | sed 's/.*SHA256:[[:space:]]*//' | tr -d ':\r ' | tr 'a-f' 'A-F')"

echo "WATCH_PUB_B64=$WATCH_PUB_B64"
echo "WATCH_FP=<手表bundleName>_$WATCH_PUB_B64"
echo "PHONE_FP=$PHONE_FP"
