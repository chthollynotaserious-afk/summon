# 机制映射与取舍

D 表示一次受限回访，A 表示以可见进度决定停手。两者都是新写的离线假设。出处详见 [DGM](DGM.md)、[autoresearch](AUTORESEARCH.md) 和 [Summon](EVIDENCE.md)。上游的直接吸收限定在实验规范，未接入产品。

|分类|原目的与实现|Summon 已有位置|缺口与最简单替代|预期收益|依赖与维护成本|最强反例|采纳条件与结果|
|---|---|---|---|---|---|---|---|
|已有可用|DGM 按 parent_commit 回放父补丁，evo_utils.get_model_patch_paths|room.grant、scope.validate、candidates.review 与 background.local|没有跨结单的失败谱系。先查同版 trace，保留有来源的摘要|不重复派单|已有 SQLite，须复核版本、权限、过期与撤回|落选稿过期后，其证据可能已失效|沿用同范围提示，禁止把相似性当签收|
|已有可用|autoresearch 在 Git 分支隔离可编辑 train.py，保留或回退|implementation.files/run、sandbox.stage/verify/dispose|语法通过不能证明行为正确。按白名单暂存、独立测试后人工决定|撤回不碰原件|已有临时文件、摘要及清理成本|候选文件被改动后强制清理会误删新内容|先复核回执，漂移则交人，绝不自动覆盖|
|已有可用|DGM 每代落盘，initialize_run 取末代恢复|store.tx、work.control/end、scope.handoff、Pi receive/pause|代内状态未必确定。查原单，未决时暂停|避免重复扣费、迟到覆盖|操作员核实空闲，版本推进需重查|本地退出时远端仍可运行|未决中断不重派。保留现有锁与回执路径|
|直接吸收|program.md 首跑、固定 prepare.py、results.tsv 分列结果|Pi artifact.reviewedSuite、control.verification/review|不提供本次研究的配对分母。先封存初始、判据、预算、逐次结果|可以复算错误采纳与成本|实验 JSON、两个摘要清单和外部观察程序|h-overlap 的凭证真实但行为有害|研究沿用。产品仍须人工决定预审覆盖|
|直接吸收|DGM 下游评测与 autoresearch.evaluate_bpb 用可比较输入验收|scripts/pi-verify.cjs、src/pi/artifact.cjs|候选仍可能影响测值。让独立观察者从输出重算，留出不反馈|暴露被局部分数掩盖的退化|多维护一个只读判据和独立求值器|不改评价文件也可让模型返回偏小的损失值|两种观察一致方可报告。错误采纳按独立观察算|
|改造后试验|DGM keep_all 与 score_child_prop 允许低分父代继续|candidates.add/drop、scope.policy、Pi revision|没有证据证明永久保留值得。仅尝试一次可接续落选稿 D|可能越过短期退步|额外摘要、搜索与一个共享槽，真实任务还需失效和删除策略|rate-cap 的子稿挤掉最后一份有效直达稿|单开留出 9/14 对固定 7/14，区间触零。保留实验|
|改造后试验|autoresearch 逐次比较 val_bpb 与简洁度|Pi revision、reserve 已有预算与未变化拦截|单分数不能处理相互冲突目标。A 只以不丢已有项的进步或等效简化重置耐心|减少重复和无效尝试|保留通过向量、计数及条目数，需领域定义|h-echo 首次重复后第三稿才正确，rate-collision 少一行却算错|单开仅 6/14，组合 7/14。停手不能替代保守验收|
|暂缓|DGM 小集过阈值后加测中集，self_improve_step.run_harness_swe|Pi productChecks、预审套件和测试输入摘要|缺有代表性的难度分层。先全跑小套件|大任务可能减少复核时间|分层、校准、缺测审计和维护开销|首层漏掉计费边界会把错误路线送上去|先证明漏检可控且确有昂贵用例，禁止省略必测项|
|暂缓|DGM 随机按分数与子代数选父，长期保留多路线|background.trace、candidates.find|召回质量、生命周期、跨任务权限没有依据。手工核一条证据|减少单一路线偏差|长期空间、隐私、清退与过期再验|h-backoff 旧路线耗掉停滞额度|新任务能事前识别有用分支、效益超过固定策略才重开|
|放弃|program.md 持续循环、失败填零、按 Git 状态回退，train.py 单步计时|work.watch、Pi pause、usage.query|缺真实成本和可靠终止。用有界尝试、未知单列、隔离销毁|避免误判和越权|依赖独立总时钟与人工接手|训练预算漏预热、评价与重试，零值可能被当作最优|不移植常驻循环、自动改本机分支或自行授权|
|放弃|按候选可影响的成绩自动选优或让其改判据|approval.prepare、artifact.verify、control.review|无法从单一数字判断需求变更。另提修改判据的请求|保留决策责任和原始证据|额外的人审与版本复核|h-gap 所有策略都签收了错误边界|任一缺测、目标冲突或需要改判据时交人，绝不自改自评|

## 许可证

Summon 的 LICENSE 和 package.json 标示 MIT。实验使用本仓导出的接口，许可沿用仓库。DGM 是 Apache-2.0，autoresearch 在固定 README 声明 MIT 但没附独立许可正文。表中两方都只参考机制和事实，未搬运源码、提示词、模型、数据集或图文素材。两份上游报告保留原作者、项目和固定版本出处。
