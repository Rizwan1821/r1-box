"use strict";
const {test}=require("node:test");
const assert=require("node:assert/strict");
const {readFileSync}=require("node:fs");
const vm=require("node:vm");

// Run the shipped UI with a controlled clock and no network or real passes.
function fixture(){
  const elements=new Map(),timers=new Set();
  function element(){
    return {dataset:{},children:[],setAttribute(){},getContext:()=>({fillRect(){}}),
      append(...items){this.children.push(...items);},
      set textContent(value){this.value=value;this.children=[];},
      get textContent(){return (this.value||"")+this.children.map(c=>c.textContent).join("");}};
  }
  function by(id){
    if(!elements.has(id))elements.set(id,element());
    return elements.get(id);
  }
  const ui=vm.createContext({
    document:{getElementById:by,createElement:element},window:{addEventListener(){}},
    location:{hash:""},sessionStorage:{getItem:()=>null},fetch:()=>new Promise(()=>{}),
    setInterval(){},setTimeout(fn){timers.add(fn);return fn;},clearTimeout(fn){timers.delete(fn);}
  });
  vm.runInContext(readFileSync(require.resolve("../web/station.js"),"utf8"),ui);
  const show=id=>ui.showPass({matrix:[[true]],pass:"Example",expires:Date.now()/1000+300},id);
  return {show,area:by("pass"),timers,ui};
}

test("hiding a pass cancels its expiry notice",async()=>{
  const {show,area,timers}=fixture();
  show(1);
  assert.equal(timers.size,1);
  await area.children.at(-1).onclick();
  assert.equal(area.textContent,"");
  assert.equal(timers.size,0);
  assert.equal(area.dataset.order,undefined);
});

test("collection clears the timer, but an active replacement still expires",()=>{
  const {show,area,timers,ui}=fixture();
  show(1);
  vm.runInContext('model={actor:{role:"resident"},bays:[],rows:[]};render()',ui);
  assert.equal(timers.size,0);
  assert.equal(area.textContent,"");
  show(2);show(3);
  assert.equal(timers.size,1);
  [...timers][0]();
  assert.match(area.textContent,/expired/);
  assert.doesNotMatch(area.textContent,/Example/);
});
