// Shell digest receipts verify exact authored bytes only after successful execution.
// Native twin: rust/tests/unit/pull_request_1188_line_operations.rs.
import {before, test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {WorkerHost} from '../../../js/server/worker-host.mjs';
import {installNodeHost} from '../../../js/agentic/node-host.mjs';
let matches, plan;
before(async()=>{
 await installNodeHost(new WorkerHost());
 ({observedDigestMatches:matches}=await import('../../../js/agentic/tool_result.mjs'));
 ({planWorkspaceChangeStep:plan}=await import('../../../js/agentic/workspace_change.mjs'));
});
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
const successReceipts=[output=>output,output=>JSON.stringify({stdout:output,exit_code:0}),output=>'Output: '+output+'\nExit Code: 0'];
test('digest normalization preserves Unicode and line-ending byte identities',()=>{
 for(const bytes of ['ascii','报告\n','Привет\r\n','no final newline']){
  const hash=digest(bytes);
  for(const receipt of successReceipts){assert.equal(matches(receipt(hash+'  f.txt\n'),hash),true);assert.equal(matches(receipt(hash+'  f.txt\n'),digest(bytes+'!')),false);}
 }
});
test('failed receipts cannot verify even when stdout contains the exact digest',()=>{
 const hash=digest('actual'),output=hash+'  f.txt\n';
 for(const receipt of [JSON.stringify({stdout:output,exit_code:1}),JSON.stringify({stdout:output,exit_code:0,is_error:true,error:'failed'}),'Output: '+output+'\nExit Code: 1'])assert.equal(matches(receipt,hash),false);
});
test('grounded workspace edit verifies receipt payload, preserving actual failed status',()=>{
 const prompt='In f.txt replace «old» with «new»',source='header\n报告 old\nfooter\n';
 for(const receipt of [...successReceipts,output=>JSON.stringify({stdout:output,exit_code:1})]){
  let bytes=source;const messages=[{role:'user',content:prompt}];const calls=[];let answer;
  for(let step=0;step<5;step++){
   const next=plan(prompt,messages,['read','edit','bash']);
   if(next?.kind==='final'){answer=next.answer;break;}
   assert.equal(next?.kind,'tool_calls');const call=next.calls[0],args=JSON.parse(call.arguments);calls.push(call.tool);
   let output='';if(call.tool==='read')output=bytes;
   if(call.tool==='read'||call.tool==='edit')assert.equal(args.path??args.filePath??args.file_path,'f.txt');
   if(call.tool==='edit')bytes=bytes.replace(args.oldString,()=>args.newString);
   if(call.tool==='bash')output=receipt(digest(bytes)+'  f.txt\n');
   const id='call_'+step;messages.push({role:'assistant',content:'',tool_calls:[{id,type:'function',function:{name:call.tool,arguments:call.arguments}}]},{role:'tool',tool_call_id:id,name:call.tool,content:output,
    ...(call.tool==='read'?{source_read:{path:'f.txt',success:true,complete:true,format:'raw'}}:{})});
  }
  assert.equal(bytes,'header\n报告 new\nfooter\n');assert.deepEqual(calls,['read','edit','bash']);
  assert.equal(answer.includes('Verification failed'),!successReceipts.includes(receipt));
 }
});

test('numbered client reads bind the exact final newline before a computed edit', () => {
 const target='settings.yml', prompt="Delete the line containing 'obsolete' from settings.yml.";
 for(const mode of ['lf','none','blank','wrong','failed','stale','cwd','changed','write']){
  const ending=mode==='none'?'':mode==='blank'?'\n\n':'\n';
  let bytes='name: test\nobsolete: true\nkeep: yes'+ending;
  const messages=[{role:'user',content:prompt}], calls=[];
  if(mode==='stale')messages.push(
   {role:'assistant',content:'',tool_calls:[{id:'prior',type:'function',function:{name:'bash',
    arguments:JSON.stringify({command:'sha256sum -- ./'+target})}}]},
   {role:'tool',tool_call_id:'prior',name:'bash',content:digest(bytes)+'  ./'+target+'\n'});
  let answer;
  const mutation=mode==='write'?'write':'edit';
  for(let step=0;step<6;step++){
   const next=plan(prompt,messages,['read',mutation,'bash']);
   if(next?.kind==='final'){answer=next.answer;break;}
   assert.equal(next?.kind,'tool_calls',mode);
   const call=next.calls[0], args=JSON.parse(call.arguments);
   calls.push(call.tool);
   let output='',is_error=false;
   if(call.tool==='read'){
    const lines=bytes.replace(/\n$/u,'').split('\n');
    output='<file>\n'+lines.map((line,i)=>String(i+1).padStart(5,'0')+'| '+line).join('\n')
      +'\n\n(End of file - total '+lines.length+' lines)\n</file>';
    call.arguments=JSON.stringify({filePath:process.cwd()+'/'+target});
   }else if(call.tool==='edit'){
    bytes=bytes.replace(args.oldString,()=>args.newString);
    if(mode==='changed')bytes=bytes.trimEnd();
   }else if(call.tool==='write'){
    bytes=args.content;
   }else{
    const before=!calls.includes(mutation);
    const path=before?'./'+target:target;
    assert.equal(args.command,'sha256sum -- '+path);
    call.arguments=JSON.stringify({...args,description:'Inspect bytes'});
    is_error=before&&mode==='failed';
    output=digest(before&&mode==='wrong'?'unexpected':bytes)+'  '+path+'\n';
    if(before&&mode==='cwd')call.arguments=JSON.stringify({...args,cwd:'elsewhere'});
   }
   const id='call_'+step;
   messages.push({role:'assistant',content:'',tool_calls:[{id,type:'function',function:{name:call.tool,arguments:call.arguments}}]},
    {role:'tool',tool_call_id:id,name:call.tool,content:output,is_error});
  }
  if(['wrong','failed','stale','cwd'].includes(mode)){
   assert.deepEqual(calls,mode==='stale'?['read']:['read','bash'],mode);
   assert.match(answer,/SourcePreimageUnavailable/u);
  }else{
   assert.deepEqual(calls,['read','bash',mutation,'bash'],mode);
   if(mode==='changed')assert.match(answer,/Verification failed/u);
   else{
    assert.equal(bytes,'name: test\nkeep: yes'+ending);
    assert.match(answer,/Deleted 1 line/u);
   }
  }
 }
});
