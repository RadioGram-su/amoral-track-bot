#!/usr/bin/env python3
"""Minimal APK packer that needs no Android SDK.

Writes a binary AndroidManifest.xml (AXML), a one-entry resources.arsc holding the
launcher icon, and an unsigned, 4-byte-aligned zip. Signing is done afterwards by apksig.

usage: apkbuild.py <classes.dex> <assets dir> <icon.png> <out.apk>
"""
import os
import struct
import sys
import zipfile

PKG = "com.reboot.week"
LABEL = "Перезагрузка"
VERSION_CODE = 1
VERSION_NAME = "1.0"
MIN_SDK, TARGET_SDK = 24, 33
ICON_ID = 0x7F010000          # package 0x7f, type 1 (mipmap), entry 0
ICON_PATH = "res/mipmap/ic_launcher.png"

ANDROID_NS = "http://schemas.android.com/apk/res/android"
ATTR = {  # android.R.attr ids, taken from the API 33 framework
    "theme": 0x01010000, "label": 0x01010001, "icon": 0x01010002, "name": 0x01010003,
    "exported": 0x01010010, "configChanges": 0x0101001F, "minSdkVersion": 0x0101020C,
    "versionCode": 0x0101021B, "versionName": 0x0101021C, "maxSdkVersion": 0x01010271,
    "targetSdkVersion": 0x01010270, "allowBackup": 0x01010280,
    "hardwareAccelerated": 0x010102D3, "roundIcon": 0x0101052C,
}
THEME_MATERIAL_NOACTIONBAR = 16974382

T_REF, T_STRING, T_INT_DEC, T_INT_HEX, T_BOOL = 0x01, 0x03, 0x10, 0x11, 0x12

# (tag, [(attr, type, value)], children)
def perm(name, maxsdk=None):
    a = [("name", T_STRING, name)]
    if maxsdk:
        a.append(("maxSdkVersion", T_INT_DEC, maxsdk))
    return ("uses-permission", a, [])

def action(n):
    return ("action", [("name", T_STRING, n)], [])

MANIFEST = ("manifest", [
    ("versionCode", T_INT_DEC, VERSION_CODE),
    ("versionName", T_STRING, VERSION_NAME),
    (None, T_STRING, ("package", PKG)),
], [
    ("uses-sdk", [("minSdkVersion", T_INT_DEC, MIN_SDK), ("targetSdkVersion", T_INT_DEC, TARGET_SDK)], []),
    perm("android.permission.POST_NOTIFICATIONS"),
    perm("android.permission.RECEIVE_BOOT_COMPLETED"),
    perm("android.permission.VIBRATE"),
    perm("android.permission.USE_EXACT_ALARM"),
    perm("android.permission.SCHEDULE_EXACT_ALARM", 32),
    ("application", [
        ("theme", T_REF, THEME_MATERIAL_NOACTIONBAR),
        ("label", T_STRING, LABEL),
        ("icon", T_REF, ICON_ID),
        ("allowBackup", T_BOOL, True),
        ("hardwareAccelerated", T_BOOL, True),
        ("roundIcon", T_REF, ICON_ID),
    ], [
        ("activity", [
            ("name", T_STRING, PKG + ".MainActivity"),
            ("exported", T_BOOL, True),
            ("configChanges", T_INT_HEX, 0x04A0 | 0x0100),  # orientation|keyboardHidden|screenSize|screenLayout
        ], [
            ("intent-filter", [], [
                action("android.intent.action.MAIN"),
                ("category", [("name", T_STRING, "android.intent.category.LAUNCHER")], []),
            ]),
        ]),
        ("receiver", [("name", T_STRING, PKG + ".AlarmReceiver"), ("exported", T_BOOL, False)], []),
        ("receiver", [("name", T_STRING, PKG + ".BootReceiver"), ("exported", T_BOOL, True)], [
            ("intent-filter", [], [
                action("android.intent.action.BOOT_COMPLETED"),
                action("android.intent.action.MY_PACKAGE_REPLACED"),
                action("android.intent.action.TIME_SET"),
                action("android.intent.action.TIMEZONE_CHANGED"),
            ]),
        ]),
    ]),
])


def pad4(b):
    return b + b"\0" * (-len(b) % 4)


def string_pool(strings, utf8=False):
    offsets, data = [], b""
    for s in strings:
        offsets.append(len(data))
        if utf8:
            enc = s.encode("utf-8")
            u16 = len(s.encode("utf-16-le")) // 2
            assert u16 < 128 and len(enc) < 128
            data += bytes([u16, len(enc)]) + enc + b"\0"
        else:
            enc = s.encode("utf-16-le")
            data += struct.pack("<H", len(enc) // 2) + enc + b"\0\0"
    data = pad4(data)
    header = 28
    strings_start = header + 4 * len(strings)
    size = strings_start + len(data)
    flags = 0x100 if utf8 else 0
    return (struct.pack("<HHIIIIII", 0x0001, header, size, len(strings), 0, flags, strings_start, 0)
            + b"".join(struct.pack("<I", o) for o in offsets) + data)


def axml(root):
    # Attribute-name strings with resource ids must come first, in resource-map order.
    res_names = []
    others = []

    def walk(node):
        tag, attrs, kids = node
        for a in attrs:
            if a[0] is not None and a[0] not in res_names:
                res_names.append(a[0])
        for k in kids:
            walk(k)
    walk(root)
    res_names.sort(key=lambda n: ATTR[n])
    strings = list(res_names)

    def idx(s):
        if s not in strings:
            strings.append(s)
        return strings.index(s)

    idx("android"); idx(ANDROID_NS)
    body = []
    ns_uri = idx(ANDROID_NS)
    body.append(struct.pack("<HHIIIII", 0x0100, 16, 24, 1, 0xFFFFFFFF, idx("android"), ns_uri))

    def node_bytes(node, line=[1]):
        tag, attrs, kids = node
        line[0] += 1
        enc = []
        for name, typ, val in attrs:
            if name is None:
                aname, sval = val
                enc.append((0xFFFFFFFF, 0xFFFFFFFF, idx(aname), idx(sval), T_STRING, idx(sval)))
                continue
            if typ == T_STRING:
                si = idx(val)
                enc.append((ATTR[name], ns_uri, strings.index(name), si, T_STRING, si))
            elif typ == T_BOOL:
                enc.append((ATTR[name], ns_uri, strings.index(name), 0xFFFFFFFF, T_BOOL, 0xFFFFFFFF if val else 0))
            else:
                enc.append((ATTR[name], ns_uri, strings.index(name), 0xFFFFFFFF, typ, val))
        enc.sort(key=lambda e: e[0])
        attr_bytes = b"".join(struct.pack("<IIIHBBI", ns, n, raw, 8, 0, t, d) for _, ns, n, raw, t, d in enc)
        ext = struct.pack("<IIHHHHHH", 0xFFFFFFFF, idx(tag), 20, 20, len(enc), 0, 0, 0)
        start = struct.pack("<HHIII", 0x0102, 16, 16 + len(ext) + len(attr_bytes), line[0], 0xFFFFFFFF) + ext + attr_bytes
        out = [start]
        for k in kids:
            out += node_bytes(k)
        out.append(struct.pack("<HHIIIII", 0x0103, 16, 24, line[0], 0xFFFFFFFF, 0xFFFFFFFF, idx(tag)))
        return out

    body += node_bytes(root)
    body.append(struct.pack("<HHIIIII", 0x0101, 16, 24, 1, 0xFFFFFFFF, idx("android"), ns_uri))
    pool = string_pool(strings)
    resmap = struct.pack("<HHI", 0x0180, 8, 8 + 4 * len(res_names)) + b"".join(struct.pack("<I", ATTR[n]) for n in res_names)
    payload = pool + resmap + b"".join(body)
    return struct.pack("<HHI", 0x0003, 8, 8 + len(payload)) + payload


def arsc():
    values = string_pool([ICON_PATH], utf8=True)
    type_strings = string_pool(["mipmap"], utf8=True)
    key_strings = string_pool(["ic_launcher"], utf8=True)
    spec = struct.pack("<HHIBBHI", 0x0202, 16, 16 + 4, 1, 0, 0, 1) + struct.pack("<I", 0)
    config = struct.pack("<I", 64) + b"\0" * 60
    type_header = 20 + len(config)
    entries = struct.pack("<I", 0)
    entry = struct.pack("<HHI", 8, 0, 0) + struct.pack("<HBBI", 8, 0, T_STRING, 0)
    entries_start = type_header + len(entries)
    rtype = (struct.pack("<HHIBBHII", 0x0201, type_header, entries_start + len(entry), 1, 0, 0, 1, entries_start)
             + config + entries + entry)
    name = PKG.encode("utf-16-le").ljust(256, b"\0")
    pkg_header = 288
    type_off = pkg_header
    key_off = type_off + len(type_strings)
    pkg_body = type_strings + key_strings + spec + rtype
    package = (struct.pack("<HHII", 0x0200, pkg_header, pkg_header + len(pkg_body), 0x7F) + name
               + struct.pack("<IIIII", type_off, 1, key_off, 1, 0) + pkg_body)
    body = values + package
    return struct.pack("<HHII", 0x0002, 12, 12 + len(body), 1) + body


def write_zip(out, entries):
    """entries: list of (name, bytes, stored). Stored entries are 4-byte aligned via an 0xD935 extra field."""
    with zipfile.ZipFile(out, "w") as z:
        for name, data, stored in entries:
            zi = zipfile.ZipInfo(name, date_time=(2026, 12, 4, 0, 0, 0))
            zi.create_system = 0
            if stored:
                zi.compress_type = zipfile.ZIP_STORED
                header_end = z.fp.tell() + 30 + len(name.encode("utf-8"))
                pad = (-(header_end + 6)) % 4
                zi.extra = struct.pack("<HHH", 0xD935, 2 + pad, 4) + b"\0" * pad
            else:
                zi.compress_type = zipfile.ZIP_DEFLATED
            z.writestr(zi, data)


def main():
    dex, assets, icon, out = sys.argv[1:5]
    entries = [
        ("AndroidManifest.xml", axml(MANIFEST), False),
        ("classes.dex", open(dex, "rb").read(), False),
        ("resources.arsc", arsc(), True),
        (ICON_PATH, open(icon, "rb").read(), True),
    ]
    for root, _, files in os.walk(assets):
        for f in sorted(files):
            p = os.path.join(root, f)
            entries.append(("assets/" + os.path.relpath(p, assets).replace(os.sep, "/"), open(p, "rb").read(), False))
    write_zip(out, entries)
    print("wrote", out, os.path.getsize(out), "bytes")


if __name__ == "__main__":
    main()
