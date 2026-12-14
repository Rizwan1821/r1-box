"use strict";
const by=id=>document.getElementById(id);
const make=(tag,text,cls)=>Object.assign(document.createElement(tag),{textContent:text||"",className:cls||""});
const launch=location.hash.slice(1);
if(/^[\w-]{42,46}$/.test(launch)){sessionStorage.setItem("r1-station",launch);history.replaceState(null,"","/");}
window.addEventListener("hashchange",()=>{if(/^[\w-]{42,46}$/.test(location.hash.slice(1)))location.reload();});
let model,pollBusy=false,passTimer;
const labels={reserved:"Reserved",ready:"Ready for pickup",collected:"Collected",expired:"Reservation expired"};
const when=t=>new Date(t*1000).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"});
const bay=n=>"Bay "+String(n).padStart(2,"0");
const note=t=>{by("message").textContent=t;};
async function api(path,body) {
  const opt={headers:{Authorization:"Bearer "+(sessionStorage.getItem("r1-station")||"")}};
  if(body){opt.method="POST";opt.headers["Content-Type"]="application/json";opt.body=JSON.stringify(body);}
  const response=await fetch("/api/"+path,opt),result=await response.json();
  if(!response.ok)throw Error(result.error||"Station unavailable.");return result;
}
function button(label,action,cls) {
  const b=make("button",label,cls);b.type="button";
  b.onclick=async()=>{b.disabled=true;try{await action();}catch(e){note(e.message);}finally{b.disabled=false;}};
  return b;
}
function input(label,control){const wrap=make("label",label);wrap.append(control);return wrap;}
function select(values){const s=make("select");for(const v of values){const o=make("option",v);o.value=v;s.append(o);}return s;}
function form(title,fields,submit,act) {
  const f=make("form"), box=make("div","","fields"),b=make("button",submit,"action");
  b.type="submit";box.append(...fields,b);f.append(make("h2",title),box);
  f.onsubmit=async e=>{e.preventDefault();b.disabled=true;try{await act();f.reset();}catch(error){note(error.message);}finally{b.disabled=false;}};
  return f;
}
async function update(path,body,message) {
  const value=await api(path,body);note(typeof message==="function"?message(value):message);
  await refresh();return value;
}
function controls() {
  const area=by("actions"),role=model.actor.role;
  const titles={courier:"Courier drop-off",resident:"Your pickups",gate:"Gate operations"};
  by("title").textContent=titles[role];by("identity").textContent=model.actor.id.toUpperCase();
  by("feed-title").textContent=role==="resident"?"Delivery inbox":"Handover log";
  if(role==="courier"){
    const ref=make("input");ref.required=true;ref.maxLength=24;ref.placeholder="MEAL-041";ref.pattern="[A-Z0-9][A-Z0-9\\-]{2,23}";
    const resident=select(model.residents);
    area.append(form("Record arrival",[input("Order reference",ref),input("Recipient",resident)],"Reserve a bay",()=>update("arrival",{reference:ref.value,resident:resident.value},"Reservation recorded.")));
  }else if(role==="gate"){
    const pass=make("input");pass.required=true;pass.autocomplete="off";pass.placeholder="R1B-…";
    area.append(form("Verify pickup",[input("Scan or paste the resident's pass",pass)],"Confirm pickup",()=>update("pickup",{pass:pass.value.trim()},v=>"Pickup recorded for "+bay(v.bay)+". Receipt "+v.receipt)));
  }
}
function clearPass(){
  clearTimeout(passTimer);
  passTimer=undefined;
  const area=by("pass");
  area.textContent="";
  delete area.dataset.order;
}
function showPass(p,id){
  clearPass();
  const area=by("pass");area.dataset.order=id;
  const canvas=make("canvas"),quiet=4,unit=6;canvas.width=canvas.height=(p.matrix.length+2*quiet)*unit;
  canvas.setAttribute("role","img");canvas.setAttribute("aria-label","Expiring pickup QR. The same pass appears below.");
  const ctx=canvas.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle="#111";
  p.matrix.forEach((r,y)=>r.forEach((on,x)=>{if(on)ctx.fillRect((x+quiet)*unit,(y+quiet)*unit,unit,unit);}));
  area.append(make("h2","Pickup pass"),canvas,make("p",p.pass,"plainpass"),make("p","Valid until "+when(p.expires)+". Show only at the gate."),button("Hide pass",clearPass));
  passTimer=setTimeout(()=>{passTimer=undefined;area.textContent="Pickup pass expired. Request a fresh pass.";},Math.max(0,p.expires*1000-Date.now()));
}
function render() {
  const role=model.actor.role,capacity=by("capacity"),feed=by("feed");
  capacity.textContent="";feed.textContent="";
  if(model.bays.length){
    capacity.append(make("h2","Locker availability"));const rack=make("div","","rack");
    for(const b of model.bays){
      const card=make("div","","bay"+(b.status?" busy":""));
      card.append(make("b",bay(b.number)),make("span",b.status?labels[b.status]:b.enabled?"Available":"Out of service"));
      if(role==="gate"&&!b.status)card.append(button(b.enabled?"Disable bay":"Enable bay",()=>update("bay",{id:b.number,enabled:!b.enabled},"Bay updated.")));
      rack.append(card);
    }capacity.append(rack);
  }
  if(!model.rows.length)feed.append(make("p",role==="resident"?"Your deliveries will appear here when a courier records an arrival.":"No handovers recorded yet.","empty"));
  for(const r of model.rows){
    const item=make("article","","entry"),head=make("div","","rowtop");
    head.append(make("h3",r.reference),make("span",labels[r.status],"stage"));
    item.append(head,make("p",bay(r.bay)+" · "+r.resident+" · Arrived "+when(r.arrived),"ticket"));
    if(r.waitSeconds!==null)item.append(make("p","Courier handover time · "+r.waitSeconds+" seconds"));
    if(r.receipt)item.append(make("p","Pickup receipt · "+r.receipt));
    if(role==="courier"&&r.status==="reserved")item.append(button("Confirm simulated deposit",()=>update("deposit",{id:r.id},"Deposit recorded. The resident inbox is updated."),"action"));
    if(role==="resident"&&r.status==="ready")item.append(button("Issue pickup pass",async()=>{const p=await api("pass",{id:r.id});showPass(p,r.id);note("A new five-minute pass is ready.");await refresh();},"action"));
    if(role==="resident"&&!r.dispute&&["ready","collected"].includes(r.status)){
      const opts=select(["Missing item","Incorrect handover","Damaged packaging"]);
      const disclosure=make("details");disclosure.append(make("summary","Report an issue"),input("Reason",opts),button("Submit issue",()=>update("dispute",{id:r.id,reason:opts.value},"Issue sent to the gate.")));item.append(disclosure);
    }
    if(r.dispute){item.append(make("p","Issue · "+r.dispute+(r.dispute_closed?" · Reviewed":" · Open")));
      if(role==="gate"&&!r.dispute_closed)item.append(button("Mark issue reviewed",()=>update("review",{id:r.id},"Issue marked reviewed.")));}
    const log=make("details"),list=make("ol");log.append(make("summary","Handover timeline"));
    for(const ev of r.events)list.append(make("li",when(ev.at)+" · "+ev.kind+" · "+ev.actor));log.append(list);item.append(log);feed.append(item);
  }
  const shown=by("pass");
  if(shown.textContent && shown.dataset.order && !model.rows.some(r=>r.id===Number(shown.dataset.order)&&r.status==="ready"))clearPass();
}
async function refresh(){const first=!model;model=await api("station");if(first)controls();render();}
by("refresh").onclick=()=>refresh().catch(e=>note(e.message));
refresh().catch(e=>note(e.message));
setInterval(async()=>{
  if(document.hidden||pollBusy||document.activeElement?.closest("#feed")||document.querySelector("#feed details[open]"))return;
  pollBusy=true;try{await refresh();}catch(e){note(e.message);}finally{pollBusy=false;}
},10000);
