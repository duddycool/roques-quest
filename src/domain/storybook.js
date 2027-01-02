export const OPENING_PAGES=Object.freeze([
 'Había una vez, en un pequeño pueblo, una pareja que soñaba con tener un hijo.',
 'Un día encontraron a un bebé en el bosque, junto al río. Lo llamaron Roque.',
 'Roque creció bueno y fuerte. Comía sano y hacía ejercicio. ¡Le encantaban los nuggets!',
 'Un día, el Rey y sus monstruos robaron casi toda la comida del pueblo.',
 'Roque, el niño más valiente del pueblo, decidió recuperar la comida.'
]);
export const ENDING_PAGES=Object.freeze([
 'El Rey se rindió: habían robado la comida porque tenían hambre.',
 'Roque les regaló sus nuggets. Los monstruos prometieron ser buenos y no volver a robar.',
 'Roque y sus amigos regresaron al pueblo. Papá y los aldeanos los recibieron con una gran fiesta.',
 'Y todos vivieron felices para siempre. ¡Fin!'
]);
export function createStory(kind='open'){return {kind,index:0,visible:0,finished:false,clock:0};}
export function tickStory(s,dt,rate=25){
 if(s.finished)return s;
 const text=(s.kind==='end'?ENDING_PAGES:OPENING_PAGES)[s.index];
 const elapsed=s.clock+Math.max(0,dt),n=Math.floor(elapsed/rate);
 return {...s,visible:Math.min(text.length,s.visible+n),clock:elapsed%rate};
}
export function storyAccept(s){
 if(s.finished)return s;
 const pages=s.kind==='end'?ENDING_PAGES:OPENING_PAGES, text=pages[s.index];
 if(s.visible<text.length)return {...s,visible:text.length,clock:0};
 if(s.index===pages.length-1)return {...s,finished:true};
 return {...s,index:s.index+1,visible:0,clock:0};
}
export function storyText(s){return (s.kind==='end'?ENDING_PAGES:OPENING_PAGES)[s.index]||'';}
