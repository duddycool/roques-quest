const DATA={
  gruncho:{speed:40,warn:700,attack:350,recover:800,range:62},
  salton:{speed:48,warn:720,attack:700,recover:730,range:90},
  bravon:{speed:56,warn:780,attack:450,recover:850,range:100},
  crocon:{speed:47,warn:650,attack:400,recover:680,range:65,weak:'dog'},
  alasombra:{speed:53,warn:780,attack:620,recover:820,range:125,weak:'cat'},
  rojil:{speed:64,warn:690,attack:420,recover:680,range:70,weak:'cat'},
  iron:{speed:33,warn:900,attack:460,recover:1150,range:77}
};
export const ENEMY_RULES=Object.freeze(DATA);
export function getEnemyRule(e) {return DATA[e.family]||DATA.gruncho;}
export function effectiveDamage(amount,family,source){return Math.max(0,amount)*(DATA[family]?.weak===source?2:1);}
export function createEnemyAction(){return {phase:'patrol',remaining:0,changed:false,hit:false};}
export function tickEnemyAction(a,rule,dt,near){
 let phase=a.phase,remaining=a.remaining-dt,changed=false,hit=a.hit;
 if(phase==='patrol'&&near){phase='warn';remaining=rule.warn;changed=true;hit=false;}
 else if(phase==='warn'&&remaining<=0){phase='attack';remaining=rule.attack;changed=true;}
 else if(phase==='attack'&&remaining<=0){phase='recover';remaining=rule.recover;changed=true;}
 else if(phase==='recover'&&remaining<=0){phase='patrol';remaining=0;changed=true;}
 return {phase,remaining,changed,hit};
}
export function requiredAbility(req,state,via='player'){
 if(!req)return true;
 return req.split('|').some(key=>key==='dog'?state.dogMounted:key==='cat'?(via==='cat'&&state.unlocked.cat):key==='parrot'?(state.parrotFlying||state.parrotRecent):false);
}
