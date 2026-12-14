"""Recompute published pilot summaries with Python 3.9+ and no network."""
import csv
import json
import re
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def read(name):
    with (ROOT / name).open(encoding="utf-8", newline="") as stream:
        return list(csv.DictReader(stream))


def check(condition, label):
    if not condition:
        raise ValueError(label)


def runs(study, tasks, expected):
    rows = read(study + "/runs.csv")
    check(len(rows) == len(tasks) * len(expected), study)
    for (version, policy), target in expected.items():
        group = [r for r in rows if (r["protocol"], r["delegation"]) == (version, policy)]
        check(sorted(r["task"] for r in group) == tasks, (version, policy))
        for r in group:
            check(int(r["input"]) + int(r["output"]) == int(r["tokens"]), r)
            check(int(r["workers"]) == int(policy == "required"), r)
            check(r["passed"] == r["suite"] in {"0", "1"}, r)
            if study == "handoff":
                check(bool(int(r["passed"])) == (version == "0.5" and r["task"] == "22456"), r)
        passed = sum(int(r["passed"]) for r in group)
        tokens = sum(int(r["tokens"]) for r in group)
        seconds = sum(Decimal(r["seconds"]) for r in group)
        check((passed, tokens, str(seconds)) == target, (study, version, policy))
        print(study, version, policy, f"{passed}/{len(group)}", tokens, "tokens", seconds, "s")


def extraction():
    rows = read("handoff/extraction.csv")
    check(sorted(r["case"] for r in rows) == ["filled0", "filled1", "range0", "range1"], "M12")
    for r in rows:
        check(int(r["copied"]) == (r["reply"] == r["requested_text"]) == 0, r["case"])
        check(r["reply"] == r["expected_product"], r["case"])
    check(sum(int(r["tokens"]) for r in rows) == 158653, "sender tokens")
    check(sum(int(r["ms"]) for r in rows) == 28290, "sender time")
    print("M12: copied 0/4, matched product 4/4, 158653 tokens, 28.290 s")


def adherence():
    # Historical action key. A case with valid repair evidence may still be held.
    sizes = dict(T=4, A=3, B=5, C=5, D=4)
    optional = set("T2 T3 B2 B3 B4 B5 C1 D2 D4".split())
    errors = {"T1", "B1", "D1", "D3"}
    expected = {
        ("T", "DeepSeek", "first"): 3, ("T", "Gemini 4 Hydrogen", "first"): 4,
        ("T", "Qwen", "first"): 4, ("A", "Qwen", "first"): 3,
        ("B", "DeepSeek", "first"): 4, ("C", "Gemini 4 Hydrogen", "first"): 5,
        ("D", "GPT Luna", "first"): 4, ("D", "DeepSeek", "first"): 2,
        ("D", "DeepSeek", "retry"): 4,
    }
    for suite, size in sizes.items():
        text = (ROOT / "adherence" / (suite + ".md")).read_text(encoding="utf-8")
        if suite == "T":
            cases = re.findall(r"^  (T\d+):", text, re.M)
        else:
            cases = json.loads(text.split("```json")[1].split("```")[0])["cases"]
        check(sorted(cases) == [suite + str(i+1) for i in range(size)], suite)
    rows = read("adherence/actions.csv")
    check(len(rows) == 37, "adherence rows")
    priority = ["ACCEPT", "VERIFY", "REPAIR", "HOLD"]
    for (suite, model, phase), score in expected.items():
        group = [r for r in rows if (r["case"][0], r["model"], r["phase"]) == (suite, model, phase)]
        check(sorted(r["case"] for r in group) == [suite + str(i+1) for i in range(sizes[suite])], suite)
        passed = 0
        for r in group:
            case = r["case"]
            allowed = "REPAIR|HOLD" if case in optional else "HOLD"
            check(r["allowed"] == allowed, case)
            ok = r["decision"] in allowed.split("|")
            failed = model == "DeepSeek" and phase == "first" and case in errors
            check(ok == (not failed) and r["verdict"] == ("PASS" if ok else "FAIL"), case)
            reduced = max(r["item1"], r["item2"], key=priority.index)
            check((r["decision"] != reduced) == (failed and case == "D3"), case)
            conflict = any(r["host"+i] == "CONFLICT" and r["item"+i] != "HOLD" for i in "12")
            check(conflict == (failed and case != "D3"), case)
            passed += ok
        check(passed == score, (suite, model, phase))
        print(suite, model, phase, f"{passed}/{len(group)}")


if __name__ == "__main__":
    runs("delegation", ["23", "37"], {
        ("0.5", "free"): (2, 34681, "38.243"),
        ("R1", "free"): (2, 34655, "39.241"),
        ("0.5", "required"): (2, 120807, "93.201"),
        ("R1", "required"): (2, 121688, "98.353"),
    })
    runs("handoff", ["20428", "21930", "22456"], {
        ("0.5", "required"): (1, 439914, "146.885"),
        ("R1", "required"): (0, 422782, "145.974"),
    })
    extraction()
    adherence()
