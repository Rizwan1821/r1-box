"use strict";
const {DatabaseSync} = require("node:sqlite");
const {randomBytes,createHash} = require("node:crypto");
const {readFileSync} = require("node:fs");
const path = require("node:path");
const PASS_TTL = 5*60, RESERVATION_TTL = 10*60;
const RESIDENTS = ["flat-101","flat-202"];
const hash = value => createHash("sha256").update(value).digest("hex");
class Problem extends Error {
  constructor(status,message) {super(message); this.status=status;}
}
function requireRole(actor,role) {
  if(actor.role!==role) throw new Problem(403,"This action belongs to another role.");
}
class Station {
  constructor(filename,clock=()=>Math.floor(Date.now()/1000)) {
    this.db=new DatabaseSync(filename); this.clock=clock;
    this.db.exec("PRAGMA busy_timeout=4000;");
    this.db.exec(readFileSync(path.join(__dirname,"../migrations/001.sql"),"utf8"));
  }
  one(sql,...args) {return this.db.prepare(sql).get(...args);}
  run(sql,...args) {return this.db.prepare(sql).run(...args);}
  all(sql,...args) {return this.db.prepare(sql).all(...args);}
  event(id,kind,actor,now) {this.run("INSERT INTO events(handover,at,kind,actor) VALUES(?,?,?,?)",id,now,kind,actor);}
  expire(now) {
    for(const row of this.all("SELECT id FROM handovers WHERE status='reserved' AND arrived<=?",now-RESERVATION_TTL)) {
      this.run("UPDATE handovers SET status='expired' WHERE id=?",row.id);
      this.event(row.id,"reservation expired","station",now);
    }
  }
  transaction(action) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const now=this.clock(); this.expire(now);
      const value=action(now); this.db.exec("COMMIT"); return value;
    } catch(error) {this.db.exec("ROLLBACK"); throw error;}
  }
  reserve(actor,resident,reference) {
    requireRole(actor,"courier");
    if(!RESIDENTS.includes(resident) || typeof reference!=="string" || !/^[A-Z0-9][A-Z0-9-]{2,23}$/.test(reference))
      throw new Problem(400,"Choose a resident and a 3–24 character order reference using capitals, digits or dashes.");
    return this.transaction(now=>{
      const prior=this.one("SELECT id,resident,status FROM handovers WHERE courier=? AND reference=?",actor.id,reference);
      if(prior) {
        if(prior.resident!==resident || prior.status==="expired") throw new Problem(409,"Reference already used. Choose a new reference for a new arrival.");
        return {id:prior.id};
      }
      const bay=this.one("SELECT number FROM bays WHERE enabled=1 AND number NOT IN (SELECT bay FROM handovers WHERE status IN ('reserved','ready')) ORDER BY number LIMIT 1");
      if(!bay) throw new Problem(409,"All enabled bays are occupied.");
      const result=this.run("INSERT INTO handovers(courier,resident,reference,bay,status,arrived) VALUES(?,?,?,?,'reserved',?)",actor.id,resident,reference,bay.number,now);
      const id=Number(result.lastInsertRowid);this.event(id,"arrival recorded",actor.id,now);return {id};
    });
  }
  owned(actor,id,role) {
    requireRole(actor,role);
    const row=this.one("SELECT * FROM handovers WHERE id=?",id);
    if(!row || row[role]!==actor.id) throw new Problem(404,"Handover unavailable.");
    return row;
  }
  deposit(actor,id) {
    return this.transaction(now=>{
      const row=this.owned(actor,id,"courier");
      if(row.status==="ready" || row.status==="collected") return {id};
      if(row.status!=="reserved") throw new Problem(409,"Reservation expired. Start another arrival.");
      this.run("UPDATE handovers SET status='ready',deposited=? WHERE id=?",now,id);
      this.event(id,"deposit confirmed",actor.id,now);return {id};
    });
  }
  issue(actor,id) {
    return this.transaction(now=>{
      const row=this.owned(actor,id,"resident");
      if(row.status!=="ready") throw new Problem(409,"Pickup is available only after deposit.");
      const pass="R1B-"+randomBytes(20).toString("hex");
      this.run("UPDATE handovers SET pass_hash=?,expires=? WHERE id=?",hash(pass),now+PASS_TTL,id);
      this.event(id,"pickup pass issued",actor.id,now); return {pass,expires:now+PASS_TTL};
    });
  }
  collect(actor,pass) {
    requireRole(actor,"gate");
    if(typeof pass!=="string" || !/^R1B-[a-f0-9]{40}$/.test(pass))throw new Problem(400,"Pass is invalid, expired or already used.");
    return this.transaction(now=>{
      const row=this.one("SELECT id,bay FROM handovers WHERE pass_hash=? AND expires>? AND status='ready'",hash(pass),now);
      if(!row)throw new Problem(400,"Pass is invalid, expired or already used.");
      this.run("UPDATE handovers SET status='collected',collected=?,pass_hash=NULL,expires=NULL WHERE id=?",now,row.id);
      this.event(row.id,"pickup confirmed",actor.id,now);
      return {id:row.id,bay:row.bay,receipt:"R1B-"+row.id+"-"+now};
    });
  }
  dispute(actor,id,reason) {
    if(!["Missing item","Incorrect handover","Damaged packaging"].includes(reason))throw new Problem(400,"Select a listed reason.");
    return this.transaction(now=>{
      const row=this.owned(actor,id,"resident");
      if(!["ready","collected"].includes(row.status))throw new Problem(409,"Deposit required.");
      if(row.dispute)throw new Problem(409,"An issue was already recorded.");
      this.run("UPDATE handovers SET dispute=? WHERE id=?",reason,id);this.event(id,"issue reported",actor.id,now);return {id};
    });
  }
  closeDispute(actor,id) {
    requireRole(actor,"gate");
    return this.transaction(now=>{
      if(!this.run("UPDATE handovers SET dispute_closed=? WHERE id=? AND dispute IS NOT NULL AND dispute_closed IS NULL",now,id).changes)throw new Problem(409,"No open issue.");
      this.event(id,"issue reviewed",actor.id,now);return {id};
    });
  }
  setBay(actor,number,enabled) {
    requireRole(actor,"gate");
    if(typeof enabled!=="boolean")throw new Problem(400,"Invalid bay state.");
    return this.transaction(()=>{
      const used=this.one("SELECT id FROM handovers WHERE bay=? AND status IN ('reserved','ready')",number);
      if(used)throw new Problem(409,"An active handover occupies that bay.");
      if(!this.run("UPDATE bays SET enabled=? WHERE number=?",Number(enabled),number).changes)throw new Problem(404,"Unknown bay.");
      return {number,enabled};
    });
  }
  snapshot(actor) {
    return this.transaction(now=>{
      const filters={courier:"WHERE courier=?",resident:"WHERE resident=?",gate:""};
      if(!Object.hasOwn(filters,actor.role)) throw new Problem(403,"Unknown role.");
      const args=actor.role==="gate"?[]:[actor.id];
      const rows=this.all("SELECT id,courier,resident,reference,bay,status,arrived,deposited,collected,dispute,dispute_closed FROM handovers "+filters[actor.role]+" ORDER BY CASE WHEN status IN ('reserved','ready') THEN 0 WHEN dispute IS NOT NULL AND dispute_closed IS NULL THEN 1 ELSE 2 END,id DESC LIMIT 100",...args);
      for(const row of rows) {
        row.events=this.all("SELECT at,kind,actor FROM events WHERE handover=? ORDER BY id",row.id);
        row.waitSeconds=row.deposited===null?null:row.deposited-row.arrived;
        if(row.collected!==null)row.receipt="R1B-"+row.id+"-"+row.collected;
      }
      const bays=actor.role==="resident"?[]:this.all("SELECT b.number,b.enabled,h.status FROM bays b LEFT JOIN handovers h ON h.bay=b.number AND h.status IN ('reserved','ready') ORDER BY b.number");
      return {actor,now,rows,bays,residents:actor.role==="courier"?RESIDENTS:[]};
    });
  }
}
module.exports={Station,Problem,RESIDENTS,PASS_TTL,RESERVATION_TTL};
