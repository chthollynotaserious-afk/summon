"""Generate the paired offline report from one frozen split. Python 3, stdlib only."""

import json
import math
import random
import statistics
import sys

POLICIES = ("once", "fixed", "archive", "progress", "both")
COMPARISONS = (("both", "fixed"), ("both", "once"), ("archive", "fixed"),
               ("progress", "fixed"), ("both", "archive"), ("both", "progress"))
FLAGS = "initialOK finalOK rescued broken relapse activeStop wrongAdoption manual accepted".split()
COUNTS = "invalid attempts units retainedBytes ledgerBytes archiveBytes recordBytes waits checks reviews lost".split()


def validate(rows):
    if not isinstance(rows, list) or not rows:
        raise ValueError("expected a nonempty array")
    families = {}
    for row in rows:
        task, project, policy = row["id"], row["project"], row["policy"]
        if not isinstance(task, str) or not task.strip() or project not in ("summon", "parcel"):
            raise ValueError("invalid task or project")
        family = families.setdefault(task, {})
        if policy not in POLICIES or policy in family:
            raise ValueError(f"{task}: unknown or duplicate policy {policy}")
        for field in FLAGS:
            if type(row[field]) not in (int, bool) or row[field] not in (0, 1):
                raise ValueError(f"{task}/{policy}: invalid flag {field}")
        for field in COUNTS:
            if type(row[field]) is not int or row[field] < 0:
                raise ValueError(f"{task}/{policy}: invalid count {field}")
        first, elapsed = row["firstMs"], row["elapsedMs"]
        timings = [elapsed] if first is None else [first, elapsed]
        for value in timings:
            if type(value) not in (float, int) or not math.isfinite(value) or value < 0:
                raise ValueError(f"{task}/{policy}: invalid time")
        initial, final = row["initialOK"], row["finalOK"]
        if row["rescued"] != (not initial and final) or row["broken"] != (initial and not final):
            raise ValueError(f"{task}/{policy}: inconsistent before/after")
        if row["wrongAdoption"] != (row["accepted"] and not final) or (not row["accepted"] and final != initial):
            raise ValueError(f"{task}/{policy}: inconsistent adoption")
        if not isinstance(row["steps"], list) or len(row["steps"]) != row["attempts"]:
            raise ValueError(f"{task}/{policy}: inconsistent attempt count")
        if max(row["invalid"], row["accepted"]) > row["attempts"]:
            raise ValueError(f"{task}/{policy}: impossible attempt outcome")
        if row["retainedBytes"] != row["ledgerBytes"] + row["archiveBytes"] + row["recordBytes"]:
            raise ValueError(f"{task}/{policy}: inconsistent storage")
        if (initial and first != 0) or (final and first is None) or (first is not None and first > elapsed):
            raise ValueError(f"{task}/{policy}: inconsistent first solution")
        if type(row["complexityDelta"]) is not int or not isinstance(row["stop"], str) or not row["stop"]:
            raise ValueError(f"{task}/{policy}: invalid complexity or stop")
        family[policy] = row

    for task, family in families.items():
        if set(family) != set(POLICIES):
            raise ValueError(f"{task}: incomplete pairing")
        if len({(row["project"], row["initialOK"]) for row in family.values()}) != 1:
            raise ValueError(f"{task}: inconsistent project or baseline")
    return [families[task] for task in sorted(families)]


def emit(*cells):
    print("|", " | ".join(str(cell).replace("|", r"\|").replace("\n", " ") for cell in cells), "|")


def header(labels):
    columns = labels.split()
    emit(*columns)
    emit(*["---"] * len(columns))


def paired_interval(differences):
    size = len(differences)
    generator = random.Random(45541)
    draws = sorted(sum(generator.choices(differences, k=size)) for _ in range(10000))
    return f"[{100 * draws[249] / size:.1f}, {100 * draws[9749] / size:.1f}]"


def report(title, families):
    print(f"\n## {title}（{len(families)} 个任务族）\n")
    header("策略 分母 初始正确 最终正确 救回 改坏 复发 主动停止 错误采纳 人工 采纳 无效迭代 退化断言")
    for policy in POLICIES:
        rows = [family[policy] for family in families]
        emit(policy, len(rows), *(sum(row[key] for row in rows) for key in FLAGS + ["invalid", "lost"]))
    print()
    header("策略 首解中位ms 未达到 尝试 检查 复核 等待 模拟步 执行ms 执行h 账本B 归档B 记录B 留存B 复杂度变化")
    for policy in POLICIES:
        rows = [family[policy] for family in families]
        times = [row["firstMs"] for row in rows if row["firstMs"] is not None]
        elapsed = sum(row["elapsedMs"] for row in rows)
        totals = {field: sum(row[field] for row in rows) for field in COUNTS + ["complexityDelta"]}
        first = f"{statistics.median(times):.3f}" if times else "—"
        emit(policy, first, len(rows) - len(times), totals["attempts"], totals["checks"], totals["reviews"],
             totals["waits"], totals["units"], f"{elapsed:.3f}", f"{elapsed / 3600000:.9f}",
             totals["ledgerBytes"], totals["archiveBytes"], totals["recordBytes"],
             totals["retainedBytes"], totals["complexityDelta"])
    print()
    header("比较 胜 负 平 正确率差 95%区间 错误采纳差 人工差 无效迭代差 模拟步差")
    for left, right in COMPARISONS:
        outcomes = [family[left]["finalOK"] - family[right]["finalOK"] for family in families]
        differences = [sum(family[left][key] - family[right][key] for family in families)
                       for key in ("wrongAdoption", "manual", "invalid", "units")]
        emit(f"{left} − {right}", outcomes.count(1), outcomes.count(-1), outcomes.count(0),
             f"{100 * sum(outcomes) / len(outcomes):+.1f}", paired_interval(outcomes), *differences)


def main(rows):
    families = validate(rows)
    print("# 离线配对复算\n")
    print("各策略共用同一组任务族。计数和成本求和，首解取已达到任务的中位数，初始正确计 0，未达到记 —。"
          "执行工时按累计毫秒折算。Token 和费用未知，模拟步不换算成费用。\n")
    print("前两项为主比较，之后为消融。按左减右列差，胜负平按最终正确与否计算，正确率差与区间单位为百分点。"
          "按任务族成对有放回抽样 10,000 次，种子 45541，取第 250 和 9750 个有序值。"
          "区间只描述本组任务的重抽样波动，小样本或全平时可能退化成单点，不能推断生产效果。")
    report("总体", families)
    for project in ("summon", "parcel"):
        subset = [family for family in families if family["once"]["project"] == project]
        if subset:
            report(project, subset)

    print("\n## 逐任务明细\n")
    header("项目 任务 策略 初→终 救/坏/复发 主停/误采/人工 采纳 无效 首解ms 尝试/步 执行ms 留存B 复杂度变化 停止原因")
    for family in families:
        for policy in POLICIES:
            row = family[policy]
            initial, final = int(row["initialOK"]), int(row["finalOK"])
            changes = "/".join(str(int(row[key])) for key in ("rescued", "broken", "relapse"))
            actions = "/".join(str(int(row[key])) for key in ("activeStop", "wrongAdoption", "manual"))
            first = "—" if row["firstMs"] is None else row["firstMs"]
            emit(row["project"], row["id"], policy, f"{initial}→{final}", changes, actions, int(row["accepted"]),
                 row["invalid"], first, f'{row["attempts"]}/{row["units"]}', row["elapsedMs"],
                 row["retainedBytes"], row["complexityDelta"], row["stop"])


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("usage: python3 summary.py rows.json")
    try:
        with open(sys.argv[1], encoding="utf-8") as source:
            main(json.load(source))
    except (KeyError, TypeError, ValueError, OSError) as error:
        sys.exit(f"invalid rows: {error}")
