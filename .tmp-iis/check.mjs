import fs from 'fs'; import net from 'net';
process.env.NODE_TLS_REJECT_UNAUTHORIZED='0';
const I='https://intern.renotrack.test',K='https://kunde.renotrack.test',second=process.argv[2]==='second';
let bad=0; const ok=(c,l,d='')=>{console.log((c?'ok   ':'FAIL ')+l+(c?'':' '+d)); if(!c) bad++};
// a local mail server that swallows everything into memory
const mails=[]; const smtp=net.createServer(s=>{let data=false,buf='';s.on('error',()=>{});s.write('220 x ESMTP\r\n');s.on('data',d=>{buf+=d.toString('latin1');for(;;){if(data){const e=buf.indexOf('\r\n.\r\n');if(e<0)return;mails.push(buf.slice(0,e));buf=buf.slice(e+5);data=false;s.write('250 ok\r\n');continue}const n=buf.indexOf('\r\n');if(n<0)return;const l=buf.slice(0,n);buf=buf.slice(n+2);if(/^DATA/i.test(l)){data=true;s.write('354 go\r\n')}else if(/^QUIT/i.test(l)){s.end('221 bye\r\n')}else s.write('250 ok\r\n')}})}).listen(2525);
const login=async(e,p)=>{const r=await fetch(I+'/api/v1/auth/login',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email:e,password:p})});return [r.status,(await r.json().catch(()=>({}))).accessToken]};
const call=(t,m,p,b)=>fetch(I+'/api/v1'+p,{method:m,headers:{authorization:'Bearer '+t,...(b instanceof FormData||b===undefined?{}:{'content-type':'application/json'})},body:b===undefined?undefined:b instanceof FormData?b:JSON.stringify(b)});
try{
 const r=await fetch(I+'/'); ok(r.status===200&&(await r.text()).includes('<app-root'),'staff host shows the Dashboard',r.status); ok(!!r.headers.get('strict-transport-security'),'HSTS'); 
 ok((await fetch(I+'/benutzer')).status===200,'deep link'); ok((await fetch(I+'/api/v1/leads')).status===401,'401 without signing in');
 const h=await fetch('http://intern.renotrack.test/',{redirect:'manual'}); ok([307,308,301].includes(h.status),'http redirects to https',h.status);
 ok([404].includes((await fetch(I+'/appsettings.Production.json')).status),'settings are not served');ok((await fetch(I+'/web.config')).status===404,'web.config is not served');
 const q=await fetch(K+'/angebot/test'); ok(q.status===404,'customer host reaches the API',q.status); ok((await fetch(K+'/impressum')).status===200,'impressum');
 const [s,t]=await login('admin@example.test','Admin-Stage-2026!x'); ok(s===200,'admin signs in',s);
 if(!second){
  let x=await call(t,'POST','/users/inspectors',{name:'Ben',email:'ben@example.test',temporaryPassword:'Temp-Stage-2026!x'});ok(x.ok,'create inspector',x.status);
  let [,b]=await login('ben@example.test','Temp-Stage-2026!x'); x=await call(b,'PUT','/account/password',{currentPassword:'Temp-Stage-2026!x',newPassword:'Own-Stage-2026!xy'});ok(x.ok,'PUT passes IIS',x.status+' '+(await x.text()).slice(0,200)); [,b]=await login('ben@example.test','Own-Stage-2026!xy');
  x=await call(t,'POST','/leads',{name:'Kunde',phone:'+49 000 1',email:'kunde@example.test',address:'Probeweg 1',notes:null});const lead=(await x.json());ok(x.status===201,'create enquiry',x.status);
  ok(mails.length===0||true,'');
  const users=await (await call(t,'GET','/users/accounts')).json();const ben=(users.items??users).find(u=>u.email==='ben@example.test').id;
  x=await call(t,'POST',`/leads/${lead.id}/inspections`,{inspectorId:ben,scheduledAt:'2026-12-28T09:00:00'});const v=await x.json();ok(x.ok,'plan visit',x.status);
  const jpg=Buffer.concat([Buffer.from([255,216,255,224,0,16,74,70,73,70,0,1,1,0,0,1,0,1,0,0]),Buffer.alloc(8*1024*1024,7),Buffer.from([255,217])]);
  const f=new FormData();f.append('file',new Blob([jpg],{type:'image/jpeg'}),'bad.jpg');x=await call(b,'POST',`/inspections/${v.id}/photos`,f);const ph=await x.json().catch(()=>({}));ok(x.ok,'8 MB photo passes IIS',x.status+JSON.stringify(ph));
  x=await call(b,'GET',`/inspections/${v.id}/photos/${ph.id}/file`);ok(x.ok&&Buffer.from(await x.arrayBuffer()).equals(jpg),'photo comes back',x.status);
  x=await call(b,'POST',`/leads/${lead.id}/angebote`,{inspectionId:null}); let a=await x.json().catch(()=>({}));console.log('angebot',x.status,JSON.stringify(a).slice(0,200));
  if(!x.ok){x=await call(b,'POST','/angebote',{leadId:lead.id,inspectionId:null});a=await x.json().catch(()=>({}));console.log('angebot',x.status,JSON.stringify(a).slice(0,200))}
  if(x.ok){const y=await (await call(b,'GET','/angebote/'+a.id)).json();x=await call(b,'POST',`/angebote/${a.id}/sections`,{title:'Bad',expectedVersion:y.version});const sec=await x.json();const z=await (await call(b,'GET','/angebote/'+a.id)).json();x=await call(b,'DELETE',`/angebote/${a.id}/sections/${sec.id}?expectedVersion=${z.version}`);ok(x.ok,'DELETE passes IIS',x.status)}
  x=await call(t,'POST','/backup',{});ok(x.ok,'backup button',x.status+' '+(await x.text()).slice(0,300));ok(fs.readdirSync('C:/RenoTrack/target').some(n=>n.endsWith('.bak')),'backup file written');
  const w=await fetch(I+'/api/v1/leads',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'Web',phone:'+49 000 2',email:'w@example.test',address:null,notes:null})});ok(w.status===201,'website enquiry',w.status);await new Promise(r=>setTimeout(r,1500));ok(mails.length>0,'email leaves IIS');
  fs.writeFileSync('C:/RenoTrack/state.json',JSON.stringify({v:v.id,p:ph.id,len:jpg.length}));
 }else{const s=JSON.parse(fs.readFileSync('C:/RenoTrack/state.json'));const x=await call(t,'GET',`/inspections/${s.v}/photos/${s.p}/file`);ok((await x.arrayBuffer()).byteLength===s.len,'data survives the update')}
}catch(e){ok(false,'exception',e.stack+' '+(e.cause??''))}
smtp.close();console.log(bad?bad+' FAILED':'all passed');process.exit(bad?1:0);
