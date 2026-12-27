'use strict';
// Only UI-owned text enters this catalog. Values are inserted once as text,
// never parsed as commands, HTML or additional message templates.
(()=>{
  const labels={
    thinking:['正在思考','Thinking'],thinkingFor:['{0} 正在思考','Waiting for {0}'],
    changeRole:['换人（只能换空着的）','Change an idle role'],addMember:['加人','Add member'],
    you:['你','You'],name:['名字','Name'],avatar:['头像','Avatar'],useDefault:['用默认','Use default'],ok:['好','OK'],
    demos:['演示','Examples'],directDemo:['直接回答','Direct answer'],denyDemo:['不让听','Decline access'],
    reviewDemo:['两人复审','Two reviewers'],busyDemo:['忙时换人','Rebind while busy'],
    unknownDemo:['STOP 后不明','Unknown after STOP'],reworkDemo:['重做看旧版','Revise and compare'],
    deskHint:['Desk 开着时，这里指定它听成什么：','Simulated Desk decision'],
    dispatch:['派活','Dispatch'],lead:['复杂任务','Complex task'],chat:['只聊聊','Discuss only'],
    deny:['这次别派','Do not dispatch'],clarify:['没听明白','Request clarification'],invalid:['没回话','No reply'],
    tier1:['一档','Tier 1'],tier2:['二档','Tier 2'],byTask:['按任务','Per task'],
    mainGroup:['主群','Main group'],queued:['待发','Pending'],waitingForYou:['等你操作','Action needed'],
    toReview:['待看','Review needed'],toTest:['待测','Ready to test'],toAccept:['待通过','Ready to accept'],
    answered:['已回答','Answered'],demoBusy:['忙','Busy'],demoIdle:['闲','Idle'],demoWaiting:['等你','Waiting'],
    demoUnknown:['不明','Unknown'],language:['界面语言','Language'],system:['跟随系统','Follow system'],
    unsaved:['语言设置未保存，仅本页生效。','Language could not be saved. This tab will keep your choice.'],
    prototype:['设计原型 · 全是模拟数据，不接模型和账本','Prototype · simulated data only, no models or ledger'],
    connecting:['正在连接 Pi…','Connecting to Pi…'],settings:['设置','Settings'],
    light:['切换到白天模式','Switch to light mode'],dark:['切换到黑夜模式','Switch to dark mode'],
    groupTitle:['新建群','New group'],groupName:['群名，比如支付回调','Group name, e.g. Payments'],
    groupHelp:['岗位与暂停状态在本项目共享。','Roles and pauses apply to the whole project.'],
    groupDemo:['要谁进群，由 Desk 按需拉。','Desk adds members when needed.'],
    cancel:['取消','Cancel'],create:['建群','Create'],approve:['同意','Approve'],decline:['不同意','Decline'],
    message:['消息','Message'],sendKeys:['Enter 发送，Shift+Enter 换行','Enter to send, Shift+Enter for a new line'],
    placeholder:['输入消息，或 @ 点名','Message or @mention a role'],
    demoPlaceholder:['@codex 要做的事 · 状态 · 暂停 · /summon stop','@codex task · /summon status · /summon stop'],
    send:['发送','Send'],once:['无人值守','Run once'],onceHint:['一次确认，仅处理本次只读任务','Approve one read-only task'],
    attention:['等你处理','Needs attention'],team:['团队','Team'],tasks:['任务','Tasks'],quota:['额度','Quota'],
    stop:['急停 · STOP','Emergency stop · STOP'],
    groupList:['群聊','Groups'],newGroup:['＋ 新建群','＋ New group'],defaultGroup:['默认群 · 终端与旧单','Default · Terminal & history'],
    demo:['Pi 离线演示','Pi offline demo'],ledger:['Pi 本机账本','Pi local ledger'],
    paused:['已暂停新派发','Dispatch paused'],quotaStop:['额度停派 {0}','Quota hold for {0}'],
    deskOn:['Kimi 已开','Kimi on'],deskOff:['Kimi 未开','Kimi off'],pause:['暂停','Pause'],resume:['恢复','Resume'],
    seats:['项目共享 {0} 个岗位','Project roles · {0}'],noTasks:['本群暂无任务','No tasks in this group'],
    history:['本群记录 · 点击查看详情','Group history · Select a task for details'],
    tip:['只发当前输入 · 点名后确认派发','Only your current message is sent. Review @mentions before dispatch.'],
    disconnected:['连接失效，请在 Pi 重新输入 /summon ui','Connection lost. Run /summon ui in Pi again.'],
    expired:['确认已到期或环境已变，请重新提交。','Approval expired or settings changed. Submit again to continue.'],
    groupChanged:['切群，先前确认已作废','Group changed. Previous approval cancelled.'],
    confirm:['确认本次操作 · {0} 前有效','Review this action · Expires at {0}'],
    fullRequest:['查看发送全文与材料','View full request and materials'],fullLog:['查看完整记录','View full record'],
    unknownValue:['读不到','Unknown'],
    exhausted:['额度停派','Quota hold'],idle:['空闲','Idle'],busy:['占用中','Busy'],running:['执行中','Running'],
    unavailable:['不可用','Unavailable'],reserved:['已预留','Reserved'],offline:['离线','Offline'],
    waiting:['待回执','Awaiting receipt'],manual:['人工接管','Manual control'],stale:['旧版本','Outdated'],
    returned:['已返回','Returned'],failed:['失败','Failed'],blocked:['已阻止','Blocked'],unknown:['结果不明','Outcome unknown'],
    cancelled:['已取消','Cancelled'],revoked:['已撤销','Revoked'],grantExpired:['已到期','Expired'],
    active:['已生效','Active'],bound:['已绑定','Bound'],approved:['已批准','Approved'],
    accepted:['已通过','Accepted'],closed:['已结束','Closed'],notAccepted:['结束未通过','Closed without acceptance'],
    verified:['已验证 · 待通过','Verified · Awaiting acceptance'],verifyFailed:['验证失败','Verification failed'],
    stopping:['已请求中断','Stop requested'],requested:['请求 {0}','Requested {0}'],actual:['实测 {0}','Observed {0}'],
    details:['详情','Details'],check:['查回执','Check receipt'],verify:['跑测试','Run tests'],
    review:['人工通过','Accept'],redo:['重做','Revise'],end:['结束任务','Close task'],
    redoHint:['请填写原派发全文，含点名。非岗位任务可追加「 -- 证据」','Enter the original request including @mentions. For tasks without a role, append " -- evidence" if needed.'],
    noSteer:['无法实时插话。请查原单或暂停，结清后再发。','Live steering is unavailable. Check or pause the task. Close it before sending another.'],
    rebind:['换绑','Rebind'],quotaUnknown:['额度未知','Quota unknown'],usage:['用量汇总','Token usage'],
    floor:['周剩余停工线 {0}%','Weekly stop threshold {0}%'],
    floorHint:['周剩余低于此百分比时停止新派发','Pause dispatch when the weekly quota remaining falls below this percentage'],
    refresh:['刷新','Refresh'],staleQuota:['已过期或受限','Expired or restricted'],
    retainedStop:['周余量未知 · 上次低于停派线 · 停派 · 重置未知','Weekly balance unknown · Last below threshold · Dispatch paused · Reset unknown'],
    remaining:['剩 {0}','{0} left'],used:['已用 {0}','{0} used'],reset:['重置 {0}','Resets {0}'],
    pool:['池 {0}','Pool {0}'],available:['可用 {0} / {1}','Available {0} / {1}'],balanceUnknown:['余量读不到','Balance unknown'],
    shared:['团队 · 全项目共享，换岗不会派发任务','Team · Shared across the project. Rebinding sends no tasks.'],
    revoke:['撤权','Revoke'],unavailableRoute:['原路线 {0} · 暂不可选','Current route {0} unavailable'],pickRoute:['请选择路线','Choose a route'],
    bind:['绑定','Bind'],remove:['移除','Remove'],guest:['临时 Work · 一档','Temporary Work · Tier 1'],
    grant:['授权 {0}','Authorize {0}'],scope:['next、#任务号、+分钟、ISO 截止时间或 manual','next, #ticket, +minutes, ISO deadline or manual'],
    cli:['本地 CLI · 只读与订阅由用户声明','Local CLI · Read-only access and subscription are user-declared'],
    refreshCli:['刷新 CLI','Refresh CLI'],cliBusy:['在途或待验收，换绑未生效','Rebinding blocked by running tasks or pending acceptance'],
    cliBlocked:['清单未核实，暂不可派发','Catalog unverified. Dispatch unavailable.'],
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
