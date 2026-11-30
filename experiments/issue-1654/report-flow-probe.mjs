// Probe: walk the agentic report flow the way Codex 0.172 drives it (issue #1654).
import {installNodeHost} from '../../js/agentic/node-host.mjs';
import {WorkerHost} from '../../js/server/worker-host.mjs';
import {planReportFlow} from '../../js/agentic/report_issue.mjs';
await installNodeHost(new WorkerHost({WebAssembly:{instantiate(){throw Error('no wasm');},compile(){throw Error('no wasm');}}}));
const tools=['request_user_input','exec_command'];
const prompt=process.argv[2]??'Зарепорти баг';
const messages=[{role:'user',content:'Как какать?'},{role:'assistant',content:'Не знаю.'},{role:'user',content:prompt}];
let plan=planReportFlow(messages,tools);
console.log(JSON.stringify(plan,null,1));
const ask={id:'q1',type:'function',function:{name:'request_user_input',arguments:plan.calls?.[0]?.arguments??'{}'}};
messages.push({role:'assistant',content:'',tool_calls:[ask]},{role:'tool',name:'request_user_input',tool_call_id:'q1',content:'request_user_input is not supported in exec mode for thread 0199'});
plan=planReportFlow(messages,tools);console.log(JSON.stringify(plan,null,1));
messages.push({role:'assistant',content:plan.answer},{role:'user',content:'1, 2, 3, 4'});
for(let step=0;step<5;step+=1){
 plan=planReportFlow(messages,tools);console.log(JSON.stringify(plan,null,1));
 if(plan.kind==='final')break;
 const c={id:'r'+step,type:'function',function:{name:plan.calls[0].tool,arguments:plan.calls[0].arguments}};
 const failure='Chunk ID: ce90bd\nWall time: 0.0000 seconds\nProcess exited with code 1\nOriginal token count: 32\nOutput:\nmktemp: mkdtemp failed on /var/folders/x/T//formal-ai-export.K7bbRB: Operation not permitted\n(formal-ai-log-v1 (object (field component (string structured_log))))';
 messages.push({role:'assistant',content:'',tool_calls:[c]},{role:'tool',name:c.function.name,tool_call_id:c.id,content:failure,is_error:true});
}
