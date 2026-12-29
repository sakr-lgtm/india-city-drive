const THREE = require("./three.js"),
  fs = require("fs");
const noop = () => {},
  c = new Proxy(
    { createLinearGradient:()=>({addColorStop:noop}),measureText: () => ({ width: 90 }) },
    { get: (t, k) => t[k] || noop },
  ),
  els = {},
  elem = () => ({
    getContext: () => c,
    style: {},
    children: [],
    replaceChildren: noop,
    classList: { remove: noop },
    selectedIndex: 0,
  });
const bag = new Map(),
  localStorage = {
    setItem: (k, v) => bag.set(k, v),
    getItem: (k) => bag.get(k),
  };
const document = {
    getElementById: (id) =>
      (els[id] ??=
        id == "osm"
          ? { textContent: fs.readFileSync("maps.json", "utf8") }
          : elem()),
    createElement: elem,
    documentElement: { outerHTML: "" },
    querySelectorAll: () => [],
  },
  window = {},
  requestAnimationFrame = noop,
  innerWidth = 1280,
  innerHeight = 800,
  devicePixelRatio = 1,
  Option = class {};
eval(
  fs.readFileSync("game.js", "utf8") +
    `
renderer={setSize:noop,render:noop,domElement:{}}
camera=new THREE.PerspectiveCamera(63,W/H,.15,440)
for(let i=0;i<3;i++){
 console.time('Setup');selectCity(i);console.timeEnd('Setup')
 for(let j=1;j<=15;j++){$('mode').value=j;choose();if(!route.length||route[0]!==spawn.r.b||!Number.isFinite(graph.d[dest.end.id]))throw Error('Bad route '+i+' '+j)}
 $('mode').value=0;start();let check=(ok,msg)=>{if(!ok)throw Error(msg)}
 check(three&&walking&&nearestCar(),'start');let n=parked.length,first=nearestCar()
 jump();drive(.025);check(jumpY>0,'jump');for(let i=0;i<60;i++)drive(.025)
 interact();check(!walking&&!motor&&n===parked.length+1&&ride===first,'entry')
 ignition();keys.w=true;for(let j=0;j<16;j++)drive(.025);check(player.v>0,'move')
 interact();check(!walking,'unsafe exit')
 keys={' ':true};for(let j=0;j<16;j++)drive(.025)
 interact();check(walking&&n===parked.length,'exit');let x=first.x,z=first.z
 keys={w:true,Shift:true};for(let j=0;j<64;j++)drive(.025);draw();check(nearestCar()&&nearestCar()!==first,'next car')
 interact();check(!walking&&ride.id!==first.id,'switch');let id=ride.id
 remember();start(true);check(ride.id===id&&parked.find(o=>o.id===first.id).x===x,'reload')
 draw();three=false;draw();interact();draw();check(walking,'second exit')
 console.log('Free drive checks passed',cities[i],n,'parked')
 $('mode').value=1;console.time('Start');start();console.timeEnd('Start')
 console.log(cities[i],dest.t.name,three,world.children.length,parked.length,bots.length)
 if(!three)throw Error('Scene failure')
 let before=remaining;keys.w=true;for(let t=0;t<135;t++)drive(.025);draw();console.log(round(before),round(remaining),player.v,condition)
 if(!(remaining<before&&player.v>0))throw Error('Could not move')
 openMap();closeMap();three=false;draw();reset()
}
`,
);
