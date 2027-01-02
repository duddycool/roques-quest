export const SCORE = Object.freeze({chest:250,nugget:10,crate:25,level:500});
export function createScoreState(){return {points:0,awarded:new Set()};}
export function awardScore(state,id,amount){
  if (!id || state.awarded.has(id) || !Number.isFinite(amount) || amount<=0)return false;
  state.awarded.add(id);state.points+=Math.floor(amount);return true;
}
export function finishScore(state,levelId,elapsedMs){
  const targetSeconds=[150,180,210,220,240,300][levelId-1]||240;
  const bonus=Math.max(0,Math.min(500,Math.floor((targetSeconds-elapsedMs/1000)*3)));
  awardScore(state,'completion',SCORE.level);awardScore(state,'time',bonus);
  return state.points;
}
