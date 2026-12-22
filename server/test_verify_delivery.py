import hashlib, importlib.util, stat, sys, tempfile, unittest, warnings, zipfile
from pathlib import Path

SENTINEL = "S3CR3T_PII_9981"


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def mline(data: bytes, rel: str, sep: str = "  ", nl: str = "\n") -> bytes:
    return f"{sha256_hex(data)}{sep}{rel}{nl}".encode("utf-8")


def load_verifier(path_str: str):
    path = Path(path_str).resolve()
    spec = importlib.util.spec_from_file_location("verifier", path)
    if spec is None or spec.loader is None:
        raise SystemExit(f"cannot import verifier: {path}")
    mod = importlib.util.module_from_spec(spec)
    sys.modules["verifier"] = mod
    spec.loader.exec_module(mod)
    return mod


VERIFIER = Path(__file__).resolve().parents[1] / 'src' / 'verify_delivery.py'


class TestDeliveryVerifier(unittest.TestCase):
    def setUp(self):
        td = tempfile.TemporaryDirectory(prefix="agy_acc_")
        self.addCleanup(td.cleanup)
        self.tmp = Path(td.name)

    def make_zip(self, name: str, items, patch=None):
        path = self.tmp / name
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            with zipfile.ZipFile(path, "w", compression=zipfile.ZIP_STORED) as zf:
                for ent, data in items:
                    zf.writestr(ent if isinstance(ent, zipfile.ZipInfo) else zipfile.ZipInfo(ent), data)
        if patch is not None:
            path.write_bytes(patch(path.read_bytes()))
        return path, sha256_hex(path.read_bytes())

    def assert_ok(self, path: Path, digest: str, matched: int):
        res = VERIFY(str(path), digest)
        self.assertIsInstance(res, dict)
        self.assertIs(res.get("ok"), True)
        self.assertEqual(res.get("sha256"), digest)
        self.assertEqual(res.get("bytes"), path.stat().st_size)
        self.assertIsInstance(res.get("manifest"), str)
        self.assertTrue(res["manifest"].strip())
        self.assertEqual(res.get("matched"), matched)

    def assert_fail(self, path: Path, digest: str, forbidden=()):
        res = VERIFY(str(path), digest)
        self.assertIsInstance(res, dict)
        self.assertIs(res.get("ok"), False)
        err = res.get("error")
        self.assertIsInstance(err, str)
        self.assertTrue(err and err == err.strip() and "\n" not in err and "\r" not in err and len(err) <= 120)
        low = err.lower()
        self.assertNotIn("traceback", low)
        for tok in (str(path), path.name, self.tmp.name, SENTINEL, *forbidden):
            if tok:
                self.assertNotIn(tok.lower(), low)
        return err

    def test_nested_manifest_uses_all_files_and_outermost_scope(self):
        inner = mline(b"value", "./a.txt")
        data = [("joint/results/a.txt", b"value"), ("joint/results/SHA256SUMS.txt", inner)]
        outer = mline(b"value", "results/a.txt") + mline(inner, "results/SHA256SUMS.txt")
        self.assert_ok(*self.make_zip("nested.zip", data), 1)
        self.assert_ok(*self.make_zip("outer.zip", [*data, ("joint/SHA256SUMS", outer)]), 2)
        for i, entry in enumerate([("outside.txt", b"x"), ("joint/b/", b""),
                                   ("joint/results/SHA256SUMS", inner),
                                   ("joint/MANIFEST.sha256", mline(inner, "results/SHA256SUMS.txt"))]):
            self.assert_fail(*self.make_zip(f"bad{i}.zip", [*data, entry]))

    def test_01_root_sha256sums_txt(self):
        m = mline(b"alpha", "a.txt") + mline(b"beta", "sub/b.txt")
        self.assert_ok(*self.make_zip("ok1.zip", [("a.txt", b"alpha"), ("sub/b.txt", b"beta"), ("SHA256SUMS.txt", m)]), 2)

    def test_02_manifest_sha256_star_dotslash(self):
        m = mline(b"one", "./a.bin", " *") + mline(b"two", "./d/b.bin", " *")
        self.assert_ok(*self.make_zip("ok2.zip", [("a.bin", b"one"), ("d/b.bin", b"two"), ("MANIFEST.sha256", m)]), 2)

    def test_03_sha256sums_bom_crlf_spaces(self):
        m = b"\xef\xbb\xbf" + mline(b"x", "dir one/my file.txt", "  ", "\r\n") + mline(b"y", "./sp ace.dat", " *", "\r\n")
        self.assert_ok(*self.make_zip("ok3.zip", [("dir one/my file.txt", b"x"), ("sp ace.dat", b"y"), ("SHA256SUMS", m)]), 2)

    def test_04_single_top_dir_relative(self):
        m = mline(b"v1", "a.txt") + mline(b"v2", "./sub/with space.txt", " *")
        items = [("top/", b""), ("top/sub/", b""), ("top/a.txt", b"v1"), ("top/sub/with space.txt", b"v2"), ("top/SHA256SUMS.txt", m)]
        self.assert_ok(*self.make_zip("ok4.zip", items), 2)

    def test_05_outer_sha256_mismatch(self):
        p, h = self.make_zip("outer.zip", [("a.txt", b"1"), ("SHA256SUMS.txt", mline(b"1", "a.txt"))])
        self.assert_fail(p, ("0" if h[0] != "0" else "1") + h[1:])

    def test_06_corrupt_non_zip(self):
        p = self.tmp / f"{SENTINEL}_bad.zip"; p.write_bytes(f"not-zip-{SENTINEL}".encode())
        self.assert_fail(p, sha256_hex(p.read_bytes()))

    def test_07_crc_mismatch(self):
        orig, fake = b"CRC_ORIG_PAYLOAD_01", b"CRC_FAKE_PAYLOAD_01"
        self.assert_fail(*self.make_zip("crc.zip", [("a.txt", orig), ("SHA256SUMS.txt", mline(fake, "a.txt"))], lambda b: b.replace(orig, fake, 1)))

    def test_08_non_regular_target_dir(self):
        d = self.tmp / f"dir_{SENTINEL}"; d.mkdir()
        self.assert_fail(d, "0" * 64)

    def test_09_encrypted_member(self):
        def enc(raw: bytes) -> bytes:
            b = bytearray(raw); b[b.index(b"PK\x03\x04") + 6] |= 1; b[b.index(b"PK\x01\x02") + 8] |= 1
            return bytes(b)
        self.assert_fail(*self.make_zip("enc.zip", [("a.txt", b"1"), ("SHA256SUMS.txt", mline(b"1", "a.txt"))], enc))

    def test_10_member_count_over_limit(self):
        files = [(f"f{i:04d}.txt", b"") for i in range(4000)]
        eh = sha256_hex(b"")
        self.assert_fail(*self.make_zip("many.zip", files + [("SHA256SUMS.txt", "".join(f"{eh}  {n}\n" for n, _ in files).encode())]))

    def test_11_zip_path_traversal(self):
        self.assert_fail(*self.make_zip("trav.zip", [("../escape_99.txt", b"x"), ("a.txt", b"1"), ("SHA256SUMS.txt", mline(b"1", "a.txt"))]), ("escape_99.txt",))

    def test_12_zip_absolute_path(self):
        for i, bad in enumerate(("/abs_99.txt", "C:/drv_99.txt")):
            with self.subTest(bad=bad):
                self.assert_fail(*self.make_zip(f"abs{i}.zip", [(bad, b"x"), ("SHA256SUMS.txt", mline(b"x", bad))]), (bad,))

    def test_13_windows_reserved_and_illegal(self):
        for i, bad in enumerate(("sub/CON.txt", "bad:99.txt")):
            with self.subTest(bad=bad):
                self.assert_fail(*self.make_zip(f"win{i}.zip", [(bad, b"x"), ("SHA256SUMS.txt", mline(b"x", bad))]), (bad,))

    def test_14_case_collision(self):
        m = mline(b"1", "Doc_99.txt") + mline(b"2", "doc_99.txt")
        self.assert_fail(*self.make_zip("case.zip", [("Doc_99.txt", b"1"), ("doc_99.txt", b"2"), ("SHA256SUMS.txt", m)]), ("Doc_99.txt",))

    def test_15_unicode_nfc_nfd_collision(self):
        nfc, nfd = "caf\u00e9.txt", "cafe\u0301.txt"
        self.assert_fail(*self.make_zip("uni.zip", [(nfc, b"1"), (nfd, b"2"), ("SHA256SUMS.txt", mline(b"1", nfc) + mline(b"2", nfd))]), (nfc, nfd))

    def test_16_file_dir_prefix_collision(self):
        m = mline(b"1", "node_99") + mline(b"2", "node_99/leaf.txt")
        self.assert_fail(*self.make_zip("pfx.zip", [("node_99", b"1"), ("node_99/leaf.txt", b"2"), ("SHA256SUMS.txt", m)]), ("node_99/leaf.txt",))

    def test_17_duplicate_zip_member(self):
        self.assert_fail(*self.make_zip("dup.zip", [("dup_99.txt", b"1"), ("dup_99.txt", b"1"), ("SHA256SUMS.txt", mline(b"1", "dup_99.txt"))]), ("dup_99.txt",))

    def test_18_zip_symlink_member(self):
        zi = zipfile.ZipInfo("sym_99.txt"); zi.external_attr = (stat.S_IFLNK | 0o777) << 16
        self.assert_fail(*self.make_zip("sym.zip", [("a.txt", b"1"), (zi, b"a.txt"), ("SHA256SUMS.txt", mline(b"1", "a.txt") + mline(b"a.txt", "sym_99.txt"))]), ("sym_99.txt",))

    def test_19_missing_manifest(self):
        self.assert_fail(*self.make_zip("nom.zip", [("a.txt", b"1")]))

    def test_20_multiple_manifest_candidates(self):
        m = mline(b"1", "a.txt")
        self.assert_fail(*self.make_zip("multi.zip", [("a.txt", b"1"), ("SHA256SUMS.txt", m), ("MANIFEST.sha256", m)]))

    def test_21_manifest_incomplete_coverage(self):
        self.assert_fail(*self.make_zip("inc.zip", [("a.txt", b"1"), ("extra_99.txt", b"2"), ("SHA256SUMS.txt", mline(b"1", "a.txt"))]), ("extra_99.txt",))

    def test_22_manifest_digest_mismatch(self):
        self.assert_fail(*self.make_zip("mis.zip", [("a.txt", b"real"), ("SHA256SUMS.txt", mline(b"wrong", "a.txt"))]))

    def test_23_manifest_lists_itself(self):
        self.assert_fail(*self.make_zip("self.zip", [("a.txt", b"1"), ("SHA256SUMS.txt", mline(b"1", "a.txt") + f"{'0' * 64}  SHA256SUMS.txt\n".encode())]))

    def test_24_manifest_invalid_entries(self):
        base = mline(b"1", "a.txt")
        for i, bad_m in enumerate((base + mline(b"1", "/a.txt"), base + mline(b"1", "../a.txt"), base * 2)):
            with self.subTest(case=i):
                self.assert_fail(*self.make_zip(f"badm{i}.zip", [("a.txt", b"1"), ("SHA256SUMS.txt", bad_m)]))

    def test_25_distinct_errors_and_redaction(self):
        sec = f"leak_{SENTINEL}.txt"; m = mline(b"1", sec)
        e_miss = self.assert_fail(*self.make_zip(f"miss_{SENTINEL}.zip", [(sec, b"1")]), (sec,))
        e_multi = self.assert_fail(*self.make_zip("dm.zip", [(sec, b"1"), ("SHA256SUMS.txt", m), ("SHA256SUMS", m)]), (sec,))
        e_inc = self.assert_fail(*self.make_zip("di.zip", [(sec, b"1"), ("unlisted_99.txt", b"2"), ("SHA256SUMS.txt", m)]), (sec, "unlisted_99.txt"))
        e_mis = self.assert_fail(*self.make_zip("dx.zip", [(sec, b"1"), ("SHA256SUMS.txt", mline(b"2", sec))]), (sec,))
        p_ok, h_ok = self.make_zip("do.zip", [(sec, b"1"), ("SHA256SUMS.txt", m)])
        e_outer = self.assert_fail(p_ok, ("0" if h_ok[0] != "0" else "1") + h_ok[1:], (sec,))
        p_bad = self.tmp / f"raw_{SENTINEL}.zip"; p_bad.write_bytes(f"broken {SENTINEL}".encode())
        e_corrupt = self.assert_fail(p_bad, sha256_hex(p_bad.read_bytes()))
        self.assertEqual(len({e_multi, e_miss, e_inc, e_mis}), 4)
        self.assertNotEqual(e_outer, e_miss)
        self.assertNotEqual(e_corrupt, e_miss)


if __name__ == "__main__":
    if len(sys.argv) > 1 and not sys.argv[1].startswith("-"):
        VERIFIER = sys.argv.pop(1)

VERIFY = load_verifier(VERIFIER).verify

if __name__ == "__main__":
    unittest.main()
