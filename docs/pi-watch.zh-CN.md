# Summon 11 中文值守清单

在桌面普通会话中单独发送一条消息。首行写设置，下面每行一项。输入「值守帮助」查看示例。

```text
自主值守到明早八点，最多调用六次，按顺序执行：
1. 写一份发布前检查清单
2. 列出发布失败后的应对措施
```

也可以发送「值守：写一份回访提纲」。系统在本机按规则解析，先显示授权卡。检查席位、模型、截止时间、预算和任务，按需编辑或拒绝。CLI 订阅席位需逐个确认。批准前不会派发本批任务。

- 默认从现在起两小时，使用 work 席，每项一次调用，仅核验文字交付。可用「持续30分钟」或「到明早8点」指定时间，按本机时区解析，确认卡显示伦敦时间。
- 「逐项盲审」需要独立的 review 和 triage 席，每项至少四次调用。预算是上限，仍受席位授权、额度和截止时间约束。
- 「按顺序执行」只在上一项验收通过后放行下一项，不自动传递上游正文。每项都应写清楚所需信息。没有指定顺序时各项独立。
- 批次最多 64 项。同项目有活动批次时不能重复启动。中文入口只生成文本任务，任务正文不会授予文件修改权限。
- 「值守进度」查询本会话批次。「停止本次值守」需要确认。也可用 `/watch status` 和 `/watch stop <runId>`。单独发送 STOP 会触发全局急停。
- 关闭前台后仍需要桌面核心运行。核心退出后需重新打开同一项目以核对原单。执行状态不明的任务不会自动重发。

保留 `/watch` JSON 入口。默认仅生成本地摘要，未配置外部回传或定时早报。应用补丁仍需单独确认精确差异。

## Offline checks

On Windows run `node desktop/build-broker.cjs` if the checkout includes this build script. Then run `node --test tests/pi-watch-language.test.cjs tests/pi-watch11.test.cjs`. Tests use temporary ledgers and synthetic provider responses.
