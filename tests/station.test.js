"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const {Station,PASS_TTL,RESERVATION_TTL}=require("../src/store");
const {create,tokens,qr}=require("../src/server");
const courier={role:"courier",id:"courier-01"}, other={role:"courier",id:"another"};
const resident={role:"resident",id:"flat-101"}, neighbor={role:"resident",id:"flat-202"},gate={role:"gate",id:"gate-01"};
function fixture(t,name=":memory:"){
  let now=1000;const station=new Station(name,()=>now);
  t.after(()=>station.db.close());
  const arrive=(ref="MEAL-041")=>station.reserve(courier,resident.id,ref).id;
  return {station,arrive,ready:()=>{const id=arrive();station.deposit(courier,id);return id;},tick:n=>{now+=n;}};
}
test("arrival, deposit, pickup and persistent receipt have independent clocks",t=>{
  const {station:s,arrive,tick}=fixture(t),id=arrive();tick(41);s.deposit(courier,id);tick(90);
  const {pass}=s.issue(resident,id);const receipt=s.collect(gate,pass);
  const row=s.snapshot(resident).rows[0];assert.equal(row.status,"collected");assert.equal(row.waitSeconds,41);
  assert.equal(row.collected-row.deposited,90);assert.equal(row.receipt,receipt.receipt);
  assert.deepEqual(row.events.map(e=>e.kind),["arrival recorded","deposit confirmed","pickup pass issued","pickup confirmed"]);
  assert.equal(s.snapshot(gate).bays[0].status,null);
});
test("each resident can see only their own handovers",t=>{
  const {station:s,ready}=fixture(t),id=ready();
  assert.deepEqual(s.snapshot(neighbor).rows,[]);assert.throws(()=>s.issue(neighbor,id),{status:404});
  assert.throws(()=>s.dispute(neighbor,id,"Missing item"),{status:404});
  assert.deepEqual(s.snapshot(other).rows,[]);assert.throws(()=>s.deposit(other,id),{status:404});
});
test("role boundaries enforced by store",t=>{
  const {station:s,ready}=fixture(t),id=ready();
  for(const fn of [()=>s.reserve(gate,resident.id,"NEW"),()=>s.issue(courier,id),()=>s.collect(resident,"invalid"),()=>s.setBay(resident,1,false),()=>s.closeDispute(courier,id)])assert.throws(fn,{status:403});
});
test("no pickup before deposit; reservation expires exactly at its deadline",t=>{
  const {station:s,arrive,tick}=fixture(t),id=arrive();assert.throws(()=>s.issue(resident,id),{status:409});
  tick(RESERVATION_TTL);assert.equal(s.snapshot(gate).rows[0].status,"expired");
  assert.throws(()=>s.deposit(courier,id),{status:409});assert.equal(s.snapshot(gate).bays[0].status,null);
});
test("same reference is idempotent even after deposit",t=>{
  const {station:s,arrive}=fixture(t),id=arrive();assert.equal(arrive(),id);
  s.deposit(courier,id);s.deposit(courier,id);assert.equal(arrive(),id);
  assert.equal(s.snapshot(courier).rows[0].events.length,2);
  assert.throws(()=>s.reserve(courier,neighbor.id,"MEAL-041"),{status:409});
});
test("rotated, expired and replayed passes fail",t=>{
  const {station:s,ready,tick}=fixture(t),id=ready();
  const old=s.issue(resident,id),next=s.issue(resident,id);
  assert.notEqual(next.pass,old.pass);assert.throws(()=>s.collect(gate,old.pass),{status:400});
  tick(PASS_TTL);assert.throws(()=>s.collect(gate,next.pass),{status:400});
  const fresh=s.issue(resident,id);s.collect(gate,fresh.pass);assert.throws(()=>s.collect(gate,fresh.pass),{status:400});
});
test("database and read models withhold bearer value and digest",t=>{
  const {station:s,ready}=fixture(t),id=ready(),{pass}=s.issue(resident,id);
  const stored=s.one("SELECT pass_hash FROM handovers WHERE id=?",id);
  assert.equal(stored.pass_hash.length,64);assert.notEqual(stored.pass_hash,pass);
  for(const actor of [gate,resident,courier]){const view=JSON.stringify(s.snapshot(actor));assert.ok(!view.includes(pass));assert.ok(!view.includes(stored.pass_hash));}
});
test("bay capacity, maintenance and uniqueness",t=>{
  const {station:s,arrive}=fixture(t);s.setBay(gate,4,false);
  for(let i=0;i<3;i++)arrive("MEAL-"+i);
  assert.throws(()=>arrive("MEAL-Z"),{status:409});
  assert.throws(()=>s.setBay(gate,1,false),{status:409});
  s.setBay(gate,4,true);arrive("MEAL-Z");assert.equal(s.snapshot(gate).rows.length,4);
  assert.throws(()=>s.run("UPDATE handovers SET bay=1 WHERE bay=2"),/UNIQUE/);
});
test("issue report and review are restricted and audited",t=>{
  const {station:s,ready}=fixture(t),id=ready();
  s.dispute(resident,id,"Missing item");assert.throws(()=>s.dispute(resident,id,"Missing item"),{status:409});
  s.closeDispute(gate,id);assert.ok(s.snapshot(resident).rows[0].dispute_closed);
  assert.throws(()=>s.closeDispute(gate,id),{status:409});
});
test("rollback includes both event and transition",t=>{
  const {station:s,arrive}=fixture(t),id=arrive();
  s.db.exec("CREATE TRIGGER stop_deposit BEFORE INSERT ON events WHEN NEW.kind='deposit confirmed' BEGIN SELECT RAISE(ABORT,'fixture'); END;");
  assert.throws(()=>s.deposit(courier,id),/fixture/);
  assert.equal(s.snapshot(gate).rows[0].status,"reserved");
});
test("reopen database and finish after server restart",t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),"r1-box-"));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,"station.db");const a=new Station(file,()=>55);
  const id=a.reserve(courier,resident.id,"RICE-8").id;a.deposit(courier,id);const p=a.issue(resident,id);a.db.close();
  const b=new Station(file,()=>90);try{assert.equal(b.collect(gate,p.pass).id,id);}finally{b.db.close();}
});
test("QR encoder emits square matrix including finder patterns",()=>{
  const matrix=qr("R1B-"+"a".repeat(40));assert.equal(matrix.length,33);
  assert.ok(matrix.every(row=>row.length===33));assert.ok(matrix[0].slice(0,7).every(Boolean));
});
async function endpoint(t){
  const {station}=fixture(t), keys=tokens(),app=create(station,keys);
  await new Promise((resolve,reject)=>app.once("error",reject).listen(0,"127.0.0.1",resolve));
  t.after(()=>new Promise(resolve=>app.close(resolve)));
  const url="http://127.0.0.1:"+app.address().port;
  const call=(role,api,body,extra={})=>{
    const key=[...keys].find(([,a])=>a.id===role)?.[0]||"invalid";
    return fetch(url+api,{method:body?"POST":"GET",headers:{Authorization:"Bearer "+key,"Content-Type":"application/json",...extra},body:body?JSON.stringify(body):undefined});
  };return call;
}
test("HTTP rejects a stranger, foreign origin, mixed roles, and oversized payloads",async t=>{
  const call=await endpoint(t);
  assert.equal((await call("nobody","/api/station")).status,401);
  assert.equal((await call("gate-01","/api/station",null,{Origin:"https://other.test"})).status,403);
  assert.equal((await call("flat-101","/api/arrival",{reference:"MEAL-3",resident:"flat-101"})).status,403);
  assert.equal((await call("courier-01","/api/arrival",{resident:"flat-101",reference:"X".repeat(2200)})).status,413);
});
test("five concurrent HTTP arrivals allocate at most four active bays",async t=>{
  const call=await endpoint(t);const all=await Promise.all(Array.from({length:5},(_,i)=>call("courier-01","/api/arrival",{reference:"MEAL-"+i,resident:"flat-101"})));
  assert.equal(all.filter(r=>r.status===200).length,4);assert.equal(all.filter(r=>r.status===409).length,1);
  const state=await (await call("gate-01","/api/station")).json();
  assert.equal(new Set(state.rows.map(r=>r.bay)).size,4);
});
test("HTTP repeated pickup cannot generate a second receipt",async t=>{
  const call=await endpoint(t),{id}=await (await call("courier-01","/api/arrival",{reference:"MEAL-1",resident:"flat-101"})).json();
  await call("courier-01","/api/deposit",{id});
  const p=await (await call("flat-101","/api/pass",{id})).json();
  assert.equal(p.matrix.length,33);
  const responses=await Promise.all([call("gate-01","/api/pickup",{pass:p.pass}),call("gate-01","/api/pickup",{pass:p.pass})]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[200,400]);
});
test("gate verification attempts are rate limited",async t=>{
  const call=await endpoint(t);
  for(let i=0;i<12;i++)assert.equal((await call("gate-01","/api/pickup",{pass:"no"})).status,400);
  assert.equal((await call("gate-01","/api/pickup",{pass:"no"})).status,429);
});
