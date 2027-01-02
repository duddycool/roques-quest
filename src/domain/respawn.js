// Checkpoint positions are feet/support references, independent of sprite height.
export function footOffset(mounted){return mounted?26:18;}
export function safeRespawn(level, checkpoint, mounted){
 const desiredX=checkpoint.x, targetY=checkpoint.surfaceY??checkpoint.y+21;
 const land=level.platforms.filter(p=>p.tile===0&&!p.requires&&desiredX>=p.x+12&&desiredX<=p.x+p.w-12)
 .sort((a,b)=>Math.abs(a.y-targetY)-Math.abs(b.y-targetY))[0];
 const fallback=level.platforms.filter(p=>p.tile===0&&!p.requires&&level.spawn.x>=p.x&&level.spawn.x<=p.x+p.w).sort((a,b)=>Math.abs(a.y-(level.spawn.y+21))-Math.abs(b.y-(level.spawn.y+21)))[0];
 const support=land||fallback;
 const x=support?Math.max(support.x+13,Math.min(support.x+support.w-13,land?desiredX:level.spawn.x)):level.spawn.x;
 const surfaceY=support?.y??targetY;
 return {x,y:surfaceY-footOffset(mounted)-2,surfaceY};
}
