# -*- coding: utf-8 -*-
"""把 hvigor 编译出的 Lite Wearable 未签名 BIN 改成 apiVersion 18、签名并打成 HAP。

用法:
    python tools/package-hap.py <out.hap> [unsigned.bin]

签名参数从环境变量或 tools/signing.properties（不要提交到 git）读取:
    SIGN_KEY_ALIAS        密钥别名
    SIGN_KEY_PWD          密钥密码
    SIGN_KEYSTORE_P12     .p12 密钥库路径
    SIGN_KEYSTORE_PWD     密钥库密码
    SIGN_APP_CERT_CER     调试证书 .cer 路径
    SIGN_PROFILE_P7B      调试 Profile .p7b 路径
可选:
    SIGN_TOOL             hap-sign-tool.jar 路径（默认自动在 DevEco SDK 里找）
    SIGN_API_VERSION      写入 config.json 的 apiVersion（默认 18）
"""
import json
import os
import struct
import subprocess
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = os.path.dirname(HERE)
DEFAULT_BIN = os.path.join(REPO, "watch", "entry", "build", "default", "outputs", "default", "bin",
                           "entry-default-unsigned.bin")
DEFAULT_TOOL = r"C:/Program Files/Huawei/DevEco Studio/sdk/default/openharmony/toolchains/lib/hap-sign-tool.jar"
TMP = os.path.join(REPO, ".sign-tmp")


def load_props():
    props = {}
    path = os.path.join(HERE, "signing.properties")
    if os.path.exists(path):
        for line in open(path, encoding="utf-8"):
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            props[k.strip()] = v.strip()
    for k in ("SIGN_KEY_ALIAS", "SIGN_KEY_PWD", "SIGN_KEYSTORE_P12", "SIGN_KEYSTORE_PWD",
              "SIGN_APP_CERT_CER", "SIGN_PROFILE_P7B"):
        if os.environ.get(k):
            props[k] = os.environ[k]
    missing = [k for k in ("SIGN_KEY_ALIAS", "SIGN_KEY_PWD", "SIGN_KEYSTORE_P12", "SIGN_KEYSTORE_PWD",
                           "SIGN_APP_CERT_CER", "SIGN_PROFILE_P7B") if not props.get(k)]
    if missing:
        raise SystemExit("缺少签名参数: " + ", ".join(missing) + "（见 tools/signing.properties.example）")
    return props


def java_exe():
    home = os.environ.get("JAVA_HOME")
    if home:
        exe = os.path.join(home, "bin", "java.exe" if os.name == "nt" else "java")
        if os.path.exists(exe):
            return exe
    return "java"


def parse_bin(d):
    bn = struct.unpack(">I", d[1:5])[0]
    head = d[:5 + bn]
    off = 5 + bn
    ents = []
    while off + 4 <= len(d):
        nl = struct.unpack(">I", d[off:off + 4])[0]
        off += 4
        if nl == 0 or nl > 2000:
            break
        nm = d[off:off + nl]
        off += nl
        dl = struct.unpack(">I", d[off:off + 4])[0]
        off += 4
        dr = d[off:off + dl]
        off += dl
        sz = struct.unpack(">Q", d[off:off + 8])[0]
        off += 8
        ents.append([nm, dr, d[off:off + sz]])
        off += sz
    return head, ents


def build_bin(head, ents):
    return head + b"".join(
        struct.pack(">I", len(n)) + n + struct.pack(">I", len(dr)) + dr + struct.pack(">Q", len(x)) + x
        for n, dr, x in ents)


def main():
    if len(sys.argv) < 2:
        raise SystemExit(__doc__)
    out = sys.argv[1]
    if not os.path.isabs(out):
        out = os.path.join(REPO, out)
    src = sys.argv[2] if len(sys.argv) > 2 else DEFAULT_BIN
    props = load_props()
    api = int(props.get("SIGN_API_VERSION") or os.environ.get("SIGN_API_VERSION") or 18)
    tool = props.get("SIGN_TOOL") or os.environ.get("SIGN_TOOL") or DEFAULT_TOOL
    if not os.path.exists(src):
        raise SystemExit("找不到未签名 BIN: " + src + "\n请先在 watch/ 目录编译（见 README）")
    if not os.path.exists(tool):
        raise SystemExit("找不到 hap-sign-tool.jar: " + tool + "（用 SIGN_TOOL 指定）")

    os.makedirs(TMP, exist_ok=True)
    head, ents = parse_bin(open(src, "rb").read())
    cfg = json.loads([e[2] for e in ents if e[0] == b"config.json"][0].decode("utf-8"))
    cfg["app"]["apiVersion"] = {"compatible": api, "target": api, "releaseType": "Release"}
    ents = [[n, dr, (json.dumps(cfg, ensure_ascii=False, indent=2).encode("utf-8") if n == b"config.json" else x)]
            for n, dr, x in ents]
    base = os.path.basename(out)
    ub = os.path.join(TMP, base.replace(".hap", ".unsigned.bin"))
    sb = os.path.join(TMP, base.replace(".hap", ".signed.bin"))
    open(ub, "wb").write(build_bin(head, ents))
    if os.path.exists(sb):
        os.remove(sb)
    cmd = [java_exe(), "-jar", tool, "sign-app", "-mode", "localSign", "-inForm", "bin",
           "-inFile", ub, "-outFile", sb,
           "-keyAlias", props["SIGN_KEY_ALIAS"], "-keyPwd", props["SIGN_KEY_PWD"],
           "-keystoreFile", props["SIGN_KEYSTORE_P12"], "-keystorePwd", props["SIGN_KEYSTORE_PWD"],
           "-appCertFile", props["SIGN_APP_CERT_CER"], "-profileFile", props["SIGN_PROFILE_P7B"],
           "-signAlg", "SHA256withECDSA", "-profileSigned", "1"]
    r = subprocess.run(cmd, capture_output=True)
    if r.returncode != 0 or not os.path.exists(sb):
        print((r.stdout + r.stderr).decode("utf-8", "replace")[-1200:])
        raise SystemExit("签名失败")
    data = open(sb, "rb").read()
    os.makedirs(os.path.dirname(out), exist_ok=True)
    if os.path.exists(out):
        os.remove(out)
    z = zipfile.ZipFile(out, "w", zipfile.ZIP_STORED)
    zi = zipfile.ZipInfo("entry-signed.bin")
    zi.compress_type = zipfile.ZIP_STORED
    zi.external_attr = 0o600 << 16
    z.writestr(zi, data)
    z.close()
    print("built", out, os.path.getsize(out), "signed:", b"hw signed app" in data, "apiVersion:", api)


if __name__ == "__main__":
    main()
