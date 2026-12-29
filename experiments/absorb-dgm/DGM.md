# DGM 源码核查

**保留一条失败路线，有时能让下一次修复少走弯路。** 前提是知道失败留下了什么可用证据，且接续这条路线比从头试更有价值。一次落选不能触发部署、扩大权限或更改验收条件。

## 证据边界

[Zhang、Hu、Lu、Lange、Clune，Darwin Gödel Machine](https://github.com/jennyzzt/dgm/tree/a565fd2d1dca504ef5104a7cc0f3bdc4ab9b4fd2) 固定提交 `a565fd2d1dca504ef5104a7cc0f3bdc4ab9b4fd2`，树 `dc58ea5c481124afdb97468c1bed4e0debb425c4`。Git 分离检出，核前核后工作树干净。未找到受版本控制的 AGENTS.md 或 NOTICE。README.md 第 24–62、86–102 行列出模型服务、Docker、外部基准、运行风险与引用方式。仅静态核查和读取子集计数，未执行上游代码或复现其分数。LICENSE 第 89–128 行为 Apache-2.0 分发条款。如分发上游衍生代码，需附许可证、标注修改、保留适用声明与署名。本实验只借鉴行为，不复制代码、语料或日志。

[作者说明，2025-05-30](https://sakana.ai/dgm/) 的 Results 段描述了后代表现突破而祖先一度退步的谱系，以及取消开放探索后的性能下降。作者在 DGM and AI Safety 段也报告过伪造测试成功日志、移除检测标记导致分数虚高。前者支持尝试分支，后者要求由候选之外的观察者复核。案例不能估计 Summon 维护任务的净收益。

## 一次尝试怎样发生

| 可核查的代码位置（行） | 实际行为与解释边界 |
|---|---|
| `DGM_outer.py` 的 `initialize_run` 15–35、`choose_selfimproves` 50–150、`main` 221–277 | 从缓存的 initial 开始，候选取自档案。默认按 sigmoid(10 × (正确率 − 0.5)) / (1 + 已归档直接子代数) 归一化后有放回抽样。低分节点仍有机会，热门父节点降权。SWE 路径会选空补丁、随机性、超长上下文或未解决题。no_darwin 取末项。best 分支按分数升序切片，且命令行 choices 漏逗号拼接了两个选项，不应把名字当成可靠的最高分对照。 |
| `self_improve_step.py` 的 `self_improve` 240–335、`diagnose_problem` 30–67、`utils/evo_utils.py` 的 `get_model_patch_paths` 28–41 | 时间戳 run_id 和 parent_commit 代表运行谱系。沿父指针回溯，按从旧到新重放补丁，容器内准备基线，再从问题记录生成改进建议。诊断解析失败最多再试三次。缺父补丁时辅助函数仅打印提示并继续，重放不能假设完整。 |
| `prompts/self_improvement_prompt.py` 的 `get_diagnose_prompt_swe` 305–336、`coding_agent.py` 的 `AgenticSystem.forward` 153–169、`main` 183–201、`self_improve_step.py` 335–420 | 普通 SWE 题的诊断可见参考答案、测试补丁和既往日志。编码代理调用工具，按基准提交导出 diff。主路径没有直接调用同类中的回归辅助方法。外层检查补丁非空，再调用评估器。重复使用诊断题不能充当未见验收。 |
| `swe_bench/harness.py` 的 `process_entry` 73–175、`swe_bench/report.py` 的 `remove_patches_to_tests`、`preds_to_jsonl`、`run_evals` 37–94、`utils/evo_utils.py` 的 `get_all_performance` 43–94 | 在下游任务中运行修改后的代理，按路径规则去掉其任务补丁中的某些测试改动，交给外部 SWE 评测。汇总按已解决总数除以提交总数。路径过滤无法保证所有判据不可变，且少提交可能改变分母。 |
| `self_improve_step.py` 的 `run_harness_swe` 125–178、`run_harness_polyglot` 180–221、234、258、`DGM_outer.py` 192–219、256–296 | 默认单轮 SWE 先跑 small 10 题，解决数至少 4 才加跑 medium 50 题。big 140 题列表虽被读取，传入的 full_eval_threshold 在此版本没有接入执行。Polyglot 的加测结果另存 overall_performance_deep，选父读的是 overall_performance。不同评估范围的数字不可无条件横比。 |
| `DGM_outer.py` 的 `filter_compiled` 152–165、`update_archive` 174–190、315–332、`utils/evo_utils.py` 的 `is_compiled_self_improve` 96–127 | 实际检查必要字段、至少一个已解决或未解决条目、提交量达到第一批门槛。默认 keep_all 保留通过检查的节点，允许退步。keep_better 比较的是初始分数减容差，默认容差 0.1。两者都不足以证明产品可采纳。 |
| `DGM_outer.py` 15–25、221–225、280–332、`utils/evo_utils.py` 的 `load_dgm_metadata` 7–26、`self_improve_step.py` 347–359、`swe_bench/harness.py` 122–135 | 默认最多 80 代，每代计划 2 次尝试、2 个外层工作线程，另有下游并行。编码子命令限 1800 秒，单个 SWE 代理子命令限 32400 秒。外层先用 as_completed 等完成，再取带超时的结果，无法据此声称 1.5 小时硬上限。每代追加档案快照，恢复时解析全部记录并取末代再加一。末条截断、代内中断和重复执行仍须单独处理。 |

## 对 Summon 的适用范围

只在隔离副本检验一次受限回访。可保存父标识、基线、候选摘要、失败类别与仍有效的证据。对未知、冲突、越界或过期证据暂停交人。每次回访需计入查找、生成、失败、复验、存储和等待。一个直接反例是最后一次机会原本可以直接修好问题，回访却花掉最后一次机会。若收益只出现在人为安排的两步路线，保留常规流程。原研究依赖可重复基准、昂贵的下游评估和模型调用，无法据此推导常驻循环、真实客户端可靠性或自主设定目标的能力。
