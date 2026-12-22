"""只读验收 ZIP 交付件：核对外层 SHA-256、ZIP 结构与 CRC、完整清单；通过不代表行为验收。"""

import hashlib
import json
import os
import re
import stat
import struct
import sys
import unicodedata
import zlib
from typing import NamedTuple

MAX_FILE = 64 * 1024 * 1024
MAX_UNPACKED = 128 * 1024 * 1024
MAX_MANIFEST = 8 * 1024 * 1024
MAX_MEMBERS = 4000
MAX_PATH_CHARS = 1024
MAX_PATH_DEPTH = 64

MANIFEST_NAMES = frozenset({"SHA256SUMS.txt", "MANIFEST.sha256", "SHA256SUMS"})
MANIFEST_LINE = re.compile(r"([0-9A-Fa-f]{64}) [ *](.+)")
ILLEGAL_CHARS = frozenset('<>:"|?*\\')
RESERVED = frozenset(
    ["CON", "PRN", "AUX", "NUL", "CLOCK$", "CONIN$", "CONOUT$"]
    + [port + digit for port in ("COM", "LPT") for digit in "123456789¹²³"]
)

EOCD = struct.Struct("<4s4H2LH")
CENTRAL = struct.Struct("<4s6H3L5H2L")
LOCAL = struct.Struct("<4s5H3L2H")
ENCRYPTED_FLAGS = 0x2041  # 传统加密、强加密、头部掩码
DESCRIPTOR_FLAG = 0x0008
UTF8_FLAG = 0x0800
DESCRIPTOR_SIZES = frozenset({0, 12, 16, 20, 24})


class DeliveryError(Exception):
    """携带标准化错误码，不含路径、成员名或明文。"""


class Member(NamedTuple):
    name: str  # 目录成员已去掉末尾斜杠
    raw_name: bytes
    is_dir: bool
    flags: int
    method: int
    crc: int
    packed: int
    size: int
    offset: int


def require(condition, error="invalid_zip"):
    if not condition:
        raise DeliveryError(error)


def read_source(path):
    """限量读入单一常规文件，并确认打开的就是检查过的那个文件。"""

    def check(info):
        reparse = getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT
        require(stat.S_ISREG(info.st_mode) and not reparse, "source_not_regular")
        require(info.st_size <= MAX_FILE, "source_too_large")

    flags = os.O_RDONLY
    for option in ("O_BINARY", "O_NOFOLLOW", "O_NONBLOCK", "O_NOINHERIT"):
        flags |= getattr(os, option, 0)
    try:
        before = os.lstat(path)
        check(before)
        with open(os.open(path, flags), "rb") as handle:
            after = os.fstat(handle.fileno())
            check(after)
            require(before.st_ino == after.st_ino, "source_changed")
            data = handle.read(MAX_FILE + 1)
    except (OSError, ValueError):
        raise DeliveryError("source_unreadable") from None
    require(len(data) <= MAX_FILE, "source_too_large")
    return data


def safe_parts(name, error):
    """拆分相对路径；拒绝绝对路径、穿越、Windows 非法名和保留设备名。"""
    require(len(name) <= MAX_PATH_CHARS, error)
    require(not any(ord(char) < 32 or char in ILLEGAL_CHARS for char in name), error)
    parts = name.split("/")
    require(len(parts) <= MAX_PATH_DEPTH, error)
    for part in parts:
        require(part and part[-1] not in " ." and len(part) <= 255, error)
        require(part.split(".")[0].rstrip(" ").upper() not in RESERVED, error)
    return parts


def fold(text):
    return unicodedata.normalize("NFC", unicodedata.normalize("NFD", text).casefold())


def check_extra(extra, name):
    """附加字段必须完整；其中的 Unicode 路径不得与成员名不一致。"""
    position = 0
    while position + 4 <= len(extra):
        tag, size = struct.unpack_from("<2H", extra, position)
        body = extra[position + 4:position + 4 + size]
        require(len(body) == size)
        require(tag != 0x7075 or body[5:] == name.encode("utf-8"))
        position += 4 + size


def read_directory(data):
    """解析中央目录，返回成员列表和目录起点；不接受分卷、ZIP64 目录或首尾附加数据。"""
    end = data.rfind(b"PK\x05\x06", max(0, len(data) - EOCD.size - 0xFFFF))
    require(end >= 0)
    _, disk, start_disk, here, count, size, start, comment = EOCD.unpack_from(data, end)
    require(end + EOCD.size + comment == len(data))
    require(disk == start_disk == 0 and here == count and start + size == end)
    require(count <= MAX_MEMBERS, "too_many_members")
    members, position = [], start
    for _ in range(count):
        (sig, _, _, flags, method, _, _, crc, packed, unpacked, name_len, extra_len,
         comment_len, member_disk, _, attrs, offset) = CENTRAL.unpack_from(data, position)
        name_end = position + CENTRAL.size + name_len
        position = name_end + extra_len + comment_len
        require(sig == b"PK\x01\x02" and member_disk == 0 and position <= end)
        require(not flags & ENCRYPTED_FLAGS, "encrypted_member")
        raw = data[name_end - name_len:name_end]
        name = raw.decode("utf-8" if flags & UTF8_FLAG else "cp437")
        check_extra(data[name_end:name_end + extra_len], name)
        is_dir = name.endswith("/")
        kind = stat.S_IFMT(attrs >> 16)
        require(kind in (0, stat.S_IFREG, stat.S_IFDIR), "member_not_regular")
        require(not attrs & stat.FILE_ATTRIBUTE_REPARSE_POINT, "member_not_regular")
        require(not kind or (kind == stat.S_IFDIR) == is_dir, "member_not_regular")
        require(is_dir or not attrs & stat.FILE_ATTRIBUTE_DIRECTORY, "member_not_regular")
        members.append(Member(name[:-1] if is_dir else name, raw, is_dir, flags,
                              method, crc, packed, unpacked, offset))
    require(position == end)
    return members, start


def check_names(members):
    """检查成员路径安全、重复、规范化或大小写冲突，以及文件与目录前缀冲突。"""
    nodes, seen = {}, set()
    for member in members:
        parts = safe_parts(member.name, "unsafe_member_path")
        for depth in range(1, len(parts) + 1):
            spelling = "/".join(parts[:depth])
            is_dir = depth < len(parts) or member.is_dir
            known, known_dir = nodes.setdefault(fold(spelling), (spelling, is_dir))
            require(known == spelling, "member_name_conflict")
            require(known_dir == is_dir, "member_prefix_conflict")
        require(member.name not in seen, "duplicate_member")
        seen.add(member.name)


def unpack_body(raw, method, budget):
    """在内存中解出一个成员，输出最多比剩余额度多一个字节。"""
    if method == 0:
        require(len(raw) <= budget, "unpacked_too_large")
        return bytes(raw)
    require(method == 8, "unsupported_compression")
    decoder = zlib.decompressobj(-zlib.MAX_WBITS)
    body = decoder.decompress(raw, budget + 1)
    require(len(body) <= budget, "unpacked_too_large")
    require(decoder.eof and not decoder.unused_data and not decoder.unconsumed_tail)
    return body


def read_members(data, members, directory_start):
    """核对本地头、连续布局、大小和 CRC，返回文件摘要及候选清单内容。"""
    view = memoryview(data)
    digests, manifests = {}, {}
    position, total, allowed_gap = 0, 0, {0}
    for member in sorted(members, key=lambda item: item.offset):
        require(member.offset - position in allowed_gap)
        (sig, _, flags, method, _, _, crc, packed, size,
         name_len, extra_len) = LOCAL.unpack_from(data, member.offset)
        name_end = member.offset + LOCAL.size + name_len
        start = name_end + extra_len
        position = start + member.packed
        require(sig == b"PK\x03\x04" and position <= directory_start)
        require(not flags & ENCRYPTED_FLAGS, "encrypted_member")
        require(method == member.method and data[name_end - name_len:name_end] == member.raw_name)
        check_extra(data[name_end:start], member.name)
        if not flags & DESCRIPTOR_FLAG:
            require(crc == member.crc and packed in (member.packed, 0xFFFFFFFF)
                    and size in (member.size, 0xFFFFFFFF))
        described = (flags | member.flags) & DESCRIPTOR_FLAG
        allowed_gap = DESCRIPTOR_SIZES if described else {0}

        body = unpack_body(view[start:position], method, MAX_UNPACKED - total)
        total += len(body)
        require(len(body) == member.size)
        require(zlib.crc32(body) == member.crc, "crc_mismatch")
        if member.is_dir:
            require(not body)
            continue
        digests[member.name] = hashlib.sha256(body).hexdigest()
        if member.name.rpartition("/")[2] in MANIFEST_NAMES:
            manifests[member.name] = body
    require(directory_start - position in allowed_gap)
    return digests, manifests


def find_manifest(members, manifests):
    """只沿所有成员共用的目录链查找，优先使用最外层完整清单。"""
    # Include directory entries even if empty. A sibling folder or file
    # outside the selected prefix prevents silently accepting a partial ZIP.
    # Explicit parent directories may appear before their descendants. Select
    # using real file paths; then validate every directory against the prefix.
    files = (m.name.rpartition("/")[0] for m in members if not m.is_dir)
    first = next(files, "")
    roots = [""] + [first[:i] for i, ch in enumerate(first) if ch == "/"]
    if first:
        roots.append(first)
    for parent in roots:
        prefix = parent + "/" if parent else ""
        found = [prefix + n for n in MANIFEST_NAMES if prefix + n in manifests]
        if not found:
            continue
        require(len(found) == 1, "manifest_ambiguous")
        if prefix:
            require(all(m.name.startswith(prefix) or
                        (m.is_dir and prefix.startswith(m.name + "/"))
                        for m in members), "manifest_incomplete")
        return found[0]
    raise DeliveryError("manifest_missing")


def parse_manifest(body, own_name):
    """解析 sha256sum 文本，返回相对清单目录的路径到摘要的映射。"""
    require(len(body) <= MAX_MANIFEST, "manifest_too_large")
    try:
        text = body.decode("utf-8-sig")
    except UnicodeDecodeError:
        raise DeliveryError("manifest_invalid") from None
    entries, seen = {}, set()
    for line in text.split("\n"):
        line = line.removesuffix("\r")
        if not line:
            continue
        match = MANIFEST_LINE.fullmatch(line)
        require(match, "manifest_invalid")
        path = match[2].removeprefix("./")
        safe_parts(path, "manifest_unsafe_path")
        key = fold(path)
        require(key != fold(own_name), "manifest_self_reference")
        require(key not in seen, "manifest_duplicate")
        require(len(seen) < MAX_MEMBERS, "manifest_too_large")
        seen.add(key)
        entries[path] = match[1].lower()
    return entries


def inspect(path, expected_sha256):
    require(isinstance(expected_sha256, str)
            and re.fullmatch(r"[0-9A-Fa-f]{64}", expected_sha256), "invalid_expected_sha256")
    data = read_source(path)
    digest = hashlib.sha256(data).hexdigest()
    require(digest == expected_sha256.lower(), "sha256_mismatch")

    members, directory_start = read_directory(data)
    check_names(members)
    digests, manifests = read_members(data, members, directory_start)

    manifest = find_manifest(members, manifests)
    parent, slash, own_name = manifest.rpartition("/")
    entries = parse_manifest(manifests[manifest], own_name)
    listed = {parent + slash + name: value for name, value in entries.items()}
    del digests[manifest]
    require(listed.keys() <= digests.keys(), "manifest_entry_missing")
    require(digests.keys() <= listed.keys(), "manifest_incomplete")
    require(listed, "manifest_empty")
    require(listed == digests, "manifest_mismatch")
    return {"ok": True, "sha256": digest, "bytes": len(data),
            "manifest": own_name, "matched": len(listed)}


def verify(path, expected_sha256) -> dict:
    """返回验收结果；失败时只给出标准化错误码。"""
    try:
        return inspect(path, expected_sha256)
    except DeliveryError as exc:
        error = str(exc)
    except (struct.error, zlib.error, UnicodeError):
        error = "invalid_zip"
    except Exception:
        error = "internal_error"
    return {"ok": False, "error": error}


def main(argv):
    if len(argv) != 3:
        print(json.dumps({"ok": False, "error": "usage"}))
        return 2
    result = verify(argv[1], argv[2])
    print(json.dumps(result))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))