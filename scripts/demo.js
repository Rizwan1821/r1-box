"use strict";
// A separate, explicitly synthetic station for a walkthrough.
const fs=require("node:fs"),path=require("node:path");
const {Station}=require("../src/store");
const file=process.argv[2]||"runtime/walkthrough.sqlite3";
fs.mkdirSync(path.dirname(file),{recursive:true});
if(fs.existsSync(file)){console.error("Choose a new demo database filename.");process.exit(2);}
const now=Math.floor(Date.now()/1000);let stamp=now-150;
const s=new Station(file,()=>stamp);
const c={id:"courier-01",role:"courier"};
try {const ready=s.reserve(c,"flat-101","MEAL-041");stamp+=33;s.deposit(c,ready.id);
  stamp=now-12;s.reserve(c,"flat-202","MEAL-042");
  console.log("Created a synthetic station with two handovers in",file);}
finally{s.db.close();}
