'use strict';
const {progressText}=require('./conversation.cjs');
const {text,deskMessage}=require('./commands.cjs');

function friendly(reason=''){
  if(['tool_request_unexecuted','no_local_measurement','work_capacity_reached'].includes(reason))return progressText[reason];
  const five=/five-hour quota below stop line: ([\w-]+)/.exec(reason);
  if(five)return five[1].toUpperCase()+' 五小时余量低于停派线，等五小时额度恢复。';
  const low=/weekly quota below stop line: ([\w-]+)/.exec(reason);
  if(low)return low[1].toUpperCase()+' 的周余量低于停派线。请点名其他空闲成员，或等额度恢复。';
  const messages=new Map([
    ['close the settled root assignment','任务尚未结算或已失效。请核对原单状态，勿重复发送。'],
    ['original revision unavailable','这条记录不支持原单重做。需要修改时，请另发一条新消息。'],
    ['use the exact original request','重做需要完整原文，请重新输入原来的请求。'],
    ['go_continued','第一次没有返回正文。客户端随后自动续答，未采纳后续结果。请查看详情，避免重复发送。'],
    ['go_not_sent','本机 OpenCode 未能发出消息，请检查登录和订阅。'],
    ['foreground pending','上一条任务还没结束。请稍等，或点名其他成员。'],
    ['run approved product tests before review','请先验证结果，再进行验收。'],
    ['configure a reviewed verification suite first','这个项目还没有配置验证工具。'],
    ['请先处理当前请求','上一条消息仍在处理，请稍后再发。'],
    ['paused','当前已暂停，请先点右上角的「恢复派活」。'],
    ['unknown target or command','没有找到这个成员或命令，输入 @ 可以选人。']
  ]);
  return messages.get(reason)||reason;
}
function chatReply(info){
  const wish=require('../wish.cjs');
  const f=info.lead&&wish.finding(info);
  if(f&&f.data.s==='OK'&&f.data.decision==='supported'&&f.data.choice==='use'&&
    !f.prohibited&&!f.deliver&&!f.gap&&!f.handover&&typeof f.data.result==='string'&&f.data.result.trim())
    return f.data.result+'\n仅供参考，依据和限制见详情。';
  return wish.render(info);
}

// The history, task list and Details keep routing metadata. A chat bubble
// contains only a real reply, an actionable problem or a live waiting state.
function waitUntil(row,info){
  if(!Number.isFinite(info.started)||!['reserved','running','waiting'].includes(row.state))return Infinity;
  return info.started+(row.position==='triage'?90000:240000);
}
function assistant(row,info,loaded=true){
  const desk=row.position==='triage'&&info.output?deskMessage(info.output):null;
  const running=['reserved','running','waiting'].includes(row.state);
  const hiddenChat=!!desk?.hiddenChat||!loaded&&!running;
  const expired=Date.now()>=waitUntil(row,info);
  const thinking=!hiddenChat&&running&&!expired&&!row.stopRequested&&!row.reason&&!info.output;
  const generated=!!desk?.generated||!info.output;
  let body='';
  if(!hiddenChat&&!thinking){
    if(row.state==='unknown')body='结果待核实，请核对原单，勿重复派发。';
    else if(row.stopRequested&&running)body=progressText.stopped;
    else if(expired)body='等待时间较长，还没收到结果。请查看原来的记录。';
    else if(desk)body=desk.body;
    else if((info.reason||row.reason)==='abandoned')body='没收到结果，你已经不等它了。';
    else if(info.output)body=chatReply(info);
    else{
      const reason=info.reason||row.reason;
      const detail=friendly(reason);
      body=detail!==reason&&detail?detail:progressText[row.state]||progressText.unknown;
    }
  }
  return {hiddenChat,thinking,generated,body:text(body)};
}

// Browser sessions receive snippets only for their own submissions and
// current group. Never add previous groups, private context or session text.
function feed(runtime,board,session){
  const rows=board.jobs.filter(j=>j.group===session.group&&session.sent?.has(j.number)).sort((a,b)=>a.number-b.number);
  if(!rows.length)return [];
  const details=runtime.c.jobDetails(rows.map(j=>j.number),session.group);
  return rows.flatMap((row,i)=>{
    const info=details[i];
    if(info.privateContext||info.sessionControl)return [];
    const {hiddenChat,thinking,generated,body}=assistant(row,info);
    return [{number:row.number,hiddenChat,thinking,generated,body:body.length>2000?body.slice(0,1999).toWellFormed()+'…':body}];
  });
}
module.exports={friendly,chatReply,assistant,waitUntil,feed};
