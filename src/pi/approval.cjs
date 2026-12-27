'use strict';
const {randomUUID}=require('node:crypto');
const {hash}=require('../store.cjs');

const scope=(group,generation)=>({nonce:randomUUID(),group,generation,expires:Date.now()+60000});
// The text, variant, profile, role, group, version and authority epochs used
// in the preview are checked again by the actual reservation transaction.
function prepare(runtime,q,prior,auth){
  if(runtime.clients?.bound(q.position))runtime.clients.verify(q.position);
  const plan=runtime.c.preview({...q,viaPi:true,uiApproval:auth},prior);
  auth.plan=hash(JSON.stringify(plan));
  const description=[plan.position,plan.route,plan.target,plan.client,plan.profile&&'profile '+plan.profile,
    plan.model,plan.effort,plan.location,plan.phase,'v'+plan.version].filter(Boolean).join(' · ');
  const details=description+'\n材料　'+(plan.materials.length?JSON.stringify(plan.materials):'仅文本')+'\n'+plan.text;
  return {q:{...q,uiApproval:auth},description,details,sessionKey:plan.sessionKey};
}
module.exports={prepare,scope};
