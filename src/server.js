"use strict";
const http=require("node:http");
const crypto=require("node:crypto");
const fs=require("node:fs");
const path=require("node:path");
const QR=require("../vendor/qr");
const levels=require("../vendor/qr/QRErrorCorrectLevel");
const {Station,Problem,RESIDENTS}=require("./store");
const assets={"/":["index.html","text/html; charset=utf-8"],"/station.css":["station.css","text/css"],"/station.js":["station.js","text/javascript"],"/box.svg":["box.svg","image/svg+xml"]};
function qr(pass) {
  const code=new QR(4,levels.M);code.addData(pass);code.make();
  return code.modules.map(row=>row.map(Boolean));
}
function tokens() {
  const list=[{id:"courier-01",role:"courier"},...RESIDENTS.map(id=>({id,role:"resident"})),{id:"gate-01",role:"gate"}];
  return new Map(list.map(actor=>[crypto.randomBytes(32).toString("base64url"),actor]));
}
async function body(req) {
  if(req.headers["content-type"]!=="application/json")throw new Problem(415,"JSON required.");
  const parts=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>2048)throw new Problem(413,"Request too large.");parts.push(chunk);}
  try {const value=JSON.parse(Buffer.concat(parts).toString("utf8"));if(!value||Array.isArray(value)||typeof value!=="object")throw Error();return value;}
  catch{throw new Problem(400,"Invalid JSON object.");}
}
function create(station,sessions) {
  const tries=new Map();
  const app=http.createServer(async(req,res)=>{
    const send=(status,data,kind="application/json")=>{
      res.writeHead(status,{"Content-Type":kind,"Cache-Control":"no-store","Referrer-Policy":"no-referrer",
        "X-Content-Type-Options":"nosniff","Content-Security-Policy":"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'"});
      res.end(kind==="application/json"?JSON.stringify(data):data);
    };
    try {
      const host="127.0.0.1:"+app.address().port;
      if(req.headers.host!==host || (req.headers.origin && req.headers.origin!=="http://"+host))throw new Problem(403,"Use the local station address.");
      if(req.method==="GET" && Object.hasOwn(assets,req.url)){
        const [file,kind]=assets[req.url];return send(200,fs.readFileSync(path.join(__dirname,"../web",file)),kind);
      }
      const auth=req.headers.authorization||"";
      const actor=auth.startsWith("Bearer ")?sessions.get(auth.slice(7)):null;
      if(!actor)throw new Problem(401,"Open a role link from the station terminal.");
      if(req.method==="GET" && req.url==="/api/station")return send(200,station.snapshot(actor));
      if(req.method!=="POST")throw new Problem(404,"Unknown action.");
      const b=await body(req);
      if(Object.hasOwn(b,"id") && (!Number.isSafeInteger(b.id)||b.id<1))throw new Problem(400,"Invalid handover ID.");
      switch(req.url){
        case "/api/arrival":return send(200,station.reserve(actor,b.resident,b.reference));
        case "/api/deposit":return send(200,station.deposit(actor,b.id??0));
        case "/api/pass":{const p=station.issue(actor,b.id??0);return send(200,{...p,matrix:qr(p.pass)});}
        case "/api/pickup":{
          if(actor.role!=="gate")throw new Problem(403,"Gate operator required.");
          const now=station.clock(),window=tries.get(actor.id)||[];
          const recent=window.filter(t=>t>now-60);
          if(recent.length>=12)throw new Problem(429,"Wait one minute before another verification.");
          recent.push(now);tries.set(actor.id,recent);
          const result=station.collect(actor,b.pass);recent.pop();return send(200,result);}
        case "/api/dispute":return send(200,station.dispute(actor,b.id??0,b.reason));
        case "/api/review":return send(200,station.closeDispute(actor,b.id??0));
        case "/api/bay":return send(200,station.setBay(actor,b.id??0,b.enabled));
        default:throw new Problem(404,"Unknown action.");
      }
    }catch(error){send(error.status||500,{error:error.status?error.message:"Station operation failed. Check the database and try again."});}
  });
  app.requestTimeout=10000;app.headersTimeout=8000;app.setTimeout(12000,socket=>socket.destroy());
  return app;
}
if(require.main===module){
  process.umask(0o077);
  const filename=process.env.R1_BOX_DB||"runtime/handovers.sqlite3";
  fs.mkdirSync(path.dirname(filename),{recursive:true});
  const store=new Station(filename), sessions=tokens(), app=create(store,sessions);
  app.on("error",err=>{console.error("Station startup failed:",err.code);process.exitCode=1;store.db.close();});
  app.listen(Number(process.env.R1_BOX_PORT||8782),"127.0.0.1",()=>{
    console.log("R1 Box · local hardware simulator. Open each role in a separate tab.");
    for(const [token,actor] of sessions)console.log(actor.id+" http://127.0.0.1:"+app.address().port+"/#"+token);
  });
}
module.exports={create,tokens,qr};
