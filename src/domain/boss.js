export const BOSS_PHASES=Object.freeze({
 1:{name:'Rey Goloso',speed:72,jumpVel:-300,warn:900,strike:470,recover:1300,color:0x7b2cbf},
 2:{name:'Rey Furioso',speed:90,jumpVel:-340,warn:820,strike:540,recover:1150,color:0x9d4edd},
 3:{name:'Rey Corona Suprema',speed:110,jumpVel:-380,warn:750,strike:620,recover:1000,color:0xc77dff}
});
export function createBossState(){return {hp:36,maxHp:36,phase:1,defeated:false,phaseChanged:false,invulnMs:0,actionTimerMs:850,currentAction:'patrol',attackKind:'slam',actionChanged:false,round:0,thresholds:[],newThresholds:[]};}
export function getBossPhaseForHp(hp,maxHp=36){if(hp<=maxHp/3)return 3;if(hp<=maxHp*2/3)return 2;return 1;}
export function damageBoss(boss,amount=1){
 if(boss.defeated||boss.invulnMs>0||amount<=0)return {boss:{...boss,phaseChanged:false,newThresholds:[]},hit:false};
 const hp=Math.max(0,boss.hp-amount),phase=getBossPhaseForHp(hp,boss.maxHp),phaseChanged=phase!==boss.phase&&hp>0;
 const newThresholds=[10,20,30].filter(t=>boss.maxHp-hp>=t&&!boss.thresholds.includes(t));
 return {boss:{...boss,hp,phase,defeated:hp<=0,phaseChanged,invulnMs:phaseChanged?650:220,
 thresholds:[...boss.thresholds,...newThresholds],newThresholds},hit:true};
}
export function tickBossState(boss,dt){
 if(boss.defeated)return boss;
 let currentAction=boss.currentAction,actionTimerMs=boss.actionTimerMs-dt,attackKind=boss.attackKind,round=boss.round,actionChanged=false;
 if(actionTimerMs<=0){
  const cfg=BOSS_PHASES[boss.phase];actionChanged=true;
  if(currentAction==='patrol'){currentAction='warn';actionTimerMs=cfg.warn;round++;attackKind=boss.phase===1?'slam':round%2?'charge':'wave';}
  else if(currentAction==='warn'){currentAction='strike';actionTimerMs=cfg.strike;}
  else if(currentAction==='strike'){currentAction='recover';actionTimerMs=cfg.recover;}
  else{currentAction='patrol';actionTimerMs=300;}
 }
 return {...boss,invulnMs:Math.max(0,boss.invulnMs-dt),actionTimerMs,currentAction,attackKind,actionChanged,round,phaseChanged:false,newThresholds:[]};
}
