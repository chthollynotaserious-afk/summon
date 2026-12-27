'use strict';
// Only UI-owned text enters this catalog. Values are inserted once as text,
// never parsed as commands, HTML or additional message templates.
(()=>{
  const labels={
    thinking:['正在思考','Thinking'],thinkingFor:['{0} 正在思考','Waiting for {0}'],
    changeRole:['更换空闲成员','Change an available member'],addMember:['加人','Add member'],
    you:['你','You'],name:['名字','Name'],avatar:['头像','Avatar'],useDefault:['用默认','Use default'],ok:['好','OK'],
    demos:['演示','Examples'],directDemo:['直接回答','Direct answer'],denyDemo:['不让听','Decline access'],
    reviewDemo:['两人复审','Two reviewers'],busyDemo:['忙时更换成员','Change a busy member'],
    unknownDemo:['急停后结果未知','Unknown result after stopping'],reworkDemo:['重做看旧版','Revise and compare'],
    deskHint:['模拟 Desk 收到消息后的决定','Choose how Desk handles the message'],
    dispatch:['派活','Dispatch'],lead:['复杂任务','Complex task'],chat:['只聊聊','Discuss only'],
    deny:['这次别派','Do not dispatch'],clarify:['没听明白','Request clarification'],invalid:['没回话','No reply'],
    tier1:['一档','Tier 1'],tier2:['二档','Tier 2'],byTask:['按任务','Per task'],
    mainGroup:['主群','Main group'],queued:['待发','Pending'],waitingForYou:['等你操作','Action needed'],
    toReview:['待看','Review needed'],toTest:['待测','Ready to test'],toAccept:['待通过','Ready to accept'],
    answered:['已回答','Answered'],demoBusy:['忙','Busy'],demoIdle:['闲','Idle'],demoWaiting:['等你','Waiting'],
    demoUnknown:['不明','Unknown'],language:['界面语言','Language'],system:['跟随系统','Follow system'],
    unsaved:['语言设置未保存，仅本页生效。','Language could not be saved. This tab will keep your choice.'],
    prototype:['演示数据 · 不调用模型，不写入任务记录','Demo only · No model calls or saved tasks'],
    connecting:['正在连接 Pi…','Connecting to Pi…'],settings:['设置','Settings'],
    light:['切换到白天模式','Switch to light mode'],dark:['切换到黑夜模式','Switch to dark mode'],
    groupTitle:['新建群','New group'],groupName:['群名，比如支付回调','Group name, e.g. Payments'],
    groupHelp:['所有群共用成员设置。暂停会影响整个项目。','Member settings and pauses apply to all groups in this project.'],
    groupDemo:['需要时，Desk 会自动邀请成员。','Desk invites members as needed.'],
    cancel:['取消','Cancel'],create:['建群','Create'],approve:['同意','Approve'],decline:['不同意','Decline'],
    message:['消息','Message'],sendKeys:['Enter 发送，Shift+Enter 换行','Enter to send, Shift+Enter for a new line'],
    placeholder:['输入消息，或用 @ 选择成员','Type a message or @mention a member'],
    demoPlaceholder:['@codex 要做的事 · 状态 · 暂停 · /summon stop','@codex task · /summon status · /summon stop'],
    send:['发送','Send'],once:['仅本次自动执行','Run once'],onceHint:['一次确认，仅处理本次只读任务','Approve one read-only task'],
    attention:['等你处理','Needs attention'],team:['团队','Team'],tasks:['任务','Tasks'],quota:['额度','Quota'],
    stop:['急停 · STOP','Emergency stop · STOP'],
    groupList:['群聊','Groups'],newGroup:['＋ 新建群','＋ New group'],defaultGroup:['默认群 · 终端与旧单','Default · Terminal & history'],
    demo:['Pi 离线演示','Pi offline demo'],ledger:['本机任务记录','Local task history'],
    paused:['已暂停新任务','New tasks paused'],quotaStop:['额度不足，已暂停 {0}','Low quota · {0} paused'],
    deskOn:['Kimi 已开','Kimi on'],deskOff:['Kimi 未开','Kimi off'],pause:['暂停','Pause'],resume:['恢复','Resume'],
    seats:['各群共用 {0} 个岗位','{0} roles shared across groups'],noTasks:['本群暂无任务','No tasks in this group'],
    history:['本群记录 · 点击查看详情','Group history · Select a task for details'],
    tip:['只发送当前消息。点名后请确认收件人。','Only this message will be sent. Check who you mentioned before sending.'],
    disconnected:['连接失效，请在 Pi 重新输入 /summon ui','Connection lost. Run /summon ui in Pi again.'],
    expired:['确认已到期或环境已变，请重新提交。','Approval expired or settings changed. Submit again to continue.'],
    groupChanged:['切群，先前确认已作废','Group changed. Previous approval cancelled.'],
    confirm:['确认本次操作 · {0} 前有效','Review this action · Expires at {0}'],
    fullRequest:['查看发送全文与材料','View full request and materials'],fullLog:['查看完整记录','View full record'],
    unknownValue:['读不到','Unknown'],
    exhausted:['额度不足，已暂停','Paused due to low quota'],idle:['空闲','Idle'],busy:['占用中','Busy'],running:['执行中','Running'],
    unavailable:['不可用','Unavailable'],reserved:['已预留','Reserved'],offline:['离线','Offline'],
    waiting:['正在等回复','Waiting for a reply'],manual:['人工接管','Manual control'],stale:['旧版本','Outdated'],
    returned:['等你检查','Ready for review'],failed:['失败','Failed'],blocked:['已阻止','Blocked'],unknown:['结果不明','Outcome unknown'],
    cancelled:['已取消','Cancelled'],revoked:['已撤销','Revoked'],grantExpired:['已到期','Expired'],
    active:['已生效','Active'],bound:['已绑定','Bound'],approved:['已批准','Approved'],
    accepted:['已通过','Accepted'],closed:['已结束','Closed'],notAccepted:['已结束，未通过','Closed without approval'],
    verified:['检查通过，等你确认','Checks passed · Awaiting approval'],verifyFailed:['检查未通过','Checks failed'],
    stopping:['已请求中断','Stop requested'],requested:['请求 {0}','Requested {0}'],actual:['实测 {0}','Observed {0}'],
    details:['详情','Details'],check:['查看回复','Check for a reply'],verify:['跑测试','Run tests'],
    review:['确认通过','Approve result'],redo:['重做','Revise'],end:['结束任务','Close task'],
    redoHint:['请粘贴原任务全文，保留 @ 点名。未指定成员时，可在末尾加上「 -- 证据」。','Paste the original task with any @mentions. If no member was named, you can append " -- evidence".'],
    noSteer:['暂时无法插话。请查看或暂停当前任务，等任务结束后再发。','You can’t add a message yet. Check or pause this task and wait until it ends.'],
    rebind:['更换绑定','Change binding'],quotaUnknown:['额度未知','Quota unknown'],usage:['用量汇总','Token usage'],
    floor:['低于 {0}% 暂停','Pause below {0}%'],
    floorHint:['本周剩余额度低于此值时，共用这份额度的成员都会暂停接收新任务。','When the weekly balance falls below this percentage, everyone sharing it stops receiving new tasks.'],
    refresh:['刷新','Refresh'],staleQuota:['已过期或受限','Expired or restricted'],
    retainedStop:['本周额度未知 · 上次额度不足，仍暂停 · 重置时间未知','Weekly quota unknown · Still paused after a low reading · Reset time unknown'],
    remaining:['剩 {0}','{0} left'],used:['已用 {0}','{0} used'],reset:['重置 {0}','Resets {0}'],
    pool:['池 {0}','Pool {0}'],available:['可用 {0} / {1}','Available {0} / {1}'],balanceUnknown:['余量读不到','Balance unknown'],
    shared:['所有群共用这些成员。更换绑定不会发送任务。','All groups share these members. Changing a binding won’t send a task.'],
    revoke:['取消授权','Revoke access'],unavailableRoute:['原路线 {0} · 暂不可选','Current route {0} unavailable'],pickRoute:['请选择路线','Choose a route'],
    bind:['绑定','Bind'],remove:['移除','Remove'],guest:['临时 Work · 一档','Temporary Work · Tier 1'],
    grant:['授权 {0}','Authorize {0}'],scope:['next、#任务号、+分钟、ISO 截止时间或 manual','next, #ticket, +minutes, ISO deadline or manual'],
    cli:['本地 CLI · 只读与订阅由用户声明','Local CLI · Read-only access and subscription are user-declared'],
    refreshCli:['刷新 CLI','Refresh CLI'],cliBusy:['任务还在进行或等你确认，绑定未更改。','A task is running or awaiting approval. The binding hasn’t changed.'],
    cliBlocked:['还没核实 CLI 列表，暂时无法发送任务。','Check the CLI list before sending tasks.'],
    disabled:['已禁用','Disabled'],read_only_unknown:['只读能力未知','Read-only status unknown'],
    subscription_unknown:['订阅未知','Subscription unknown'],client_busy:['有待处理任务','Busy'],
    client_catalog_changed:['清单已变化，需刷新','Catalog changed. Refresh to continue.'],
    client_not_verified:['未核实','Unverified'],
    loginUnknown:['登录未核实','Login unverified'],inspect:['检查','Check'],release:['释放 {0}','Release {0}'],
    take:['接管 {0}','Take control of {0}'],back:['返回','Back'],close:['关闭','Close'],
    local:['本地','Local'],sources:['本地来源 · {0}','Local sources · {0}'],
    readOnly:['按需只读 · 仅选定片段和收件人后可引用','Read-only on demand. Select an excerpt and a recipient to quote it.'],
    noSources:['未配置来源。请在本机设置 SUMMON_PI_CONTEXT 后重启 Pi。','No sources configured. Set SUMMON_PI_CONTEXT locally and restart Pi.'],
    memory:['记忆','Memory'],enable:['启用','Enable'],progress:['进度','Progress'],find:['检索','Browse'],
    keyword:['关键词，留空预览前 20 行','Search or leave blank for the first 20 lines'],search:['搜索','Search'],
    updated:['文件更新于 {0}','File updated {0}'],events:['{0} 条事件','Events · {0}'],
    completed:['已完成 {0} / {1} · 进行中 {2}','Completed {0} / {1} · Active {2}'],
    started:['回合开始','Turn started'],ended:['回合结束','Turn ended'],interrupted:['已中断','Interrupted'],
    inputReceived:['收到输入','Input received'],assistantUpdate:['助手有更新','Assistant update'],
    noMatches:['没有可预览的匹配片段','No matching excerpts'],line:['第 {0} 行','Line {0}'],excerpt:['选择片段','Select excerpt'],
    recipient:['选择一个空闲岗位','Choose an idle role'],task:['本次任务','Task for this excerpt'],preview:['预览派发','Review dispatch']
  };
  if(typeof module!=='undefined'&&module.exports){module.exports=labels;return}
  const root=document.documentElement,live=document.body.classList.contains('live');
  const valid=mode=>['system','zh-CN','en'].includes(mode);
  const language=mode=>mode==='system'?(/^zh/i.test(navigator.language)?'zh-CN':'en'):mode;
  let mode='system',save,queue=Promise.resolve();
  const english=()=>root.lang==='en';
  function text(key,...values){
    const pair=labels[key];
    if(!Object.hasOwn(labels,key))throw Error('Missing UI text '+key);
    return pair[english()?1:0].replace(/\{(\d+)\}/g,(_,i)=>String(values[i]));
  }
  const attributes={txt:'textContent',tip:'title',hint:'placeholder',aria:'ariaLabel'};
  function paint(){
    for(const [attr,prop] of Object.entries(attributes)){
      for(const node of document.querySelectorAll('[data-'+attr+']'))node[prop]=text(node.dataset[attr]);
    }
  }
  function apply(next){
    mode=valid(next)?next:'system';
    root.lang=language(mode);
    document.getElementById('language').value=mode;
    paint();
    dispatchEvent(new Event('summon-language'));
  }
  function setup(initial,store){
    save=store;
    apply(initial);
    const input=document.getElementById('language'),notice=document.getElementById('languageNotice');
    input.onchange=()=>{
      const next=input.value;
      if(!valid(next))return;
      apply(next);
      notice.hidden=true;
      queue=queue.then(()=>save(next)).catch(()=>{if(mode===next)notice.hidden=false});
    };
  }
  root.lang=language(mode);
  addEventListener('languagechange',()=>{if(mode==='system')apply(mode)});
  window.SummonLanguage=Object.freeze({text,english,setup,paint});
  if(!live){
    let stored;
    try{stored=localStorage.getItem('summon.language')}catch{}
    setup(stored,value=>localStorage.setItem('summon.language',value));
  }
})();
