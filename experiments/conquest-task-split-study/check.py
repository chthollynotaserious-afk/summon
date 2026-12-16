import csv
import hashlib
import json
from pathlib import Path

root = Path(__file__).resolve().parent

with (root / "summary8.csv").open(encoding="utf-8-sig", newline="") as f:
    rows = list(csv.DictReader(f))

assert len(rows) == 8, f"Expected 8 rows, got {len(rows)}"

sub_dirs = [
    "01_sol_med",
    "02_sol_low",
    "03_gemini_h4_med",
    "04_gemini_h4_low",
    "05_qwen4_35b_think",
    "06_qwen4_35b_nothink",
    "07_minimax_m3_run1",
    "08_minimax_m3_run2",
]

total_official = 0
total_pair = 0
for row, sdir in zip(rows, sub_dirs):
    ow = int(row["official_wins"])
    od = int(row["official_draws"])
    ol = int(row["official_losses"])
    og = int(row["official_games"])
    assert ow + od + ol == og == 480
    total_official += og

    pw = int(row["pair_wins"])
    pd = int(row["pair_draws"])
    pl = int(row["pair_losses"])
    pg = int(row["pair_games"])
    assert pw + pd + pl == pg == 1344
    total_pair += pg

    t_sum = sum(int(row[f"tier{k}_wins"]) + int(row[f"tier{k}_draws"]) + int(row[f"tier{k}_losses"]) for k in range(1, 6))
    assert t_sum == 480
    assert sum(int(row[f"tier{k}_wins"]) for k in range(1, 6)) == ow

    bot_path = root / "submissions" / sdir / "bot.cpp"
    source = bot_path.read_bytes()
    expected_sha = row["source_sha256"]
    actual_sha = hashlib.sha256(source).hexdigest()
    if actual_sha != expected_sha:
        message = f"SHA mismatch for {sdir}"
        # Diagnose old checkouts without accepting normalized bytes as evidence.
        if b"\r\n" in source and hashlib.sha256(source.replace(b"\r\n", b"\n")).hexdigest() == expected_sha:
            message += ": CRLF conversion detected. Verify a fresh checkout of the same revision."
        raise AssertionError(message)
    print(f"Group {row['group']} ({row['id']}): score={row['score']} r={float(row['r']):.3f} pair_wr={float(row['pair_win_rate']):.4f} sha={actual_sha[:12]}")

assert total_official == 3840
assert total_pair // 2 == 5376
s8 = json.loads((root / "summary8.json").read_text(encoding="utf-8"))
assert s8["official_games"] == 3840 and s8["pair_games"] == 5376 and s8["total_games"] == 9216
print("All 8-group offline arithmetic, SHA-256, and JSON consistency checks passed (9,216 games).")
