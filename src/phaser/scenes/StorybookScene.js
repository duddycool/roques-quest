import {createStory,tickStory,storyAccept,storyText,OPENING_PAGES,ENDING_PAGES} from '../../domain/storybook.js';
export class StorybookScene extends Phaser.Scene {
 constructor(){super({key:'StorybookScene'});}
 layout(){ return this.kind==='end'?(this.state.index<2?{x:44,y:407,w:539,h:131}:{x:44,y:418,w:539,h:132}):(this.state.index<3?{x:44,y:345,w:424,h:101}:{x:44,y:322,w:424,h:110}); }
 init(data){this.kind=data?.kind==='end'?'end':'open';this.nextData=data?.nextData||{};}
 create(){
  this.rq=this.game.registry.get('rq');this.rq.input.clearAll();
  window.dispatchEvent(new CustomEvent('rq-scene-change'));
  const tc=document.getElementById('touch-controls'),pb=document.getElementById('pause-btn');
  if(tc){tc.style.display='';tc.classList.add('menu-controls');}
  if(pb)pb.style.display='none';
  this.rq.sfx.playMusic(this.kind==='end'?'victory':'menu');
  this.state=createStory(this.kind);this.acceptArmed=false;this.reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches||false;
  this.cameras.main.setBackgroundColor('#171027');
  this.add.rectangle(240,135,480,270,0x171027);
  this.page=this.add.image(240,133,this.kind+'-1').setDisplaySize(248,248);
  // Opaque parchment overlay covers every printed glyph on original art,
  // while illustration, borders, numeral and floral ornament remain original.
  const size=this.kind==='end'?627:512;
  const box=this.layout();
  const scale=248/size, left=116,top=9;
  this.paper=this.add.image(left+box.x*scale,top+box.y*scale,this.kind+'-1-paper').setOrigin(0,0).setDisplaySize(box.w*scale,box.h*scale);
  this.label=this.add.text(240,top+(box.y+box.h/2)*scale,'',{
    fontFamily:'Georgia, serif',fontStyle:'bold',fontSize:'10px',color:'#4a2415',align:'center',
    wordWrap:{width:box.w*scale-8,useAdvancedWrap:true},lineSpacing:1
  }).setOrigin(.5);
  this.hint=this.add.text(240,265,'A · LEER', {fontFamily:'Courier New',fontStyle:'bold',fontSize:'8px',color:'#f4c95d'}).setOrigin(.5);
  this.pageNumber=this.add.text(368,13,'',{fontFamily:'Courier New',fontSize:'8px',color:'#e7d2ad'}).setOrigin(0,0);
  this.status=document.createElement('div');this.status.setAttribute('role','status');this.status.setAttribute('aria-live','polite');this.status.style.cssText='position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)';document.body.appendChild(this.status);
  this.events.once('shutdown',()=>{this.status?.remove();delete window.__RQ_STORY__;});
  window.__RQ_STORY__=()=>({kind:this.kind,index:this.state.index+1,visible:this.state.visible,length:storyText(this.state).length,text:this.label.text,finished:this.state.finished});
  this.refresh(true);
 }
 refresh(newPage=false){
  const text=storyText(this.state);
  if(newPage){
    this.page.setTexture(this.kind+'-'+(this.state.index+1)).setDisplaySize(248,248);
    const size=this.kind==='end'?627:512,box=this.layout(),scale=248/size;
    this.paper.setTexture(this.kind+'-'+(this.state.index+1)+'-paper').setPosition(116+box.x*scale,9+box.y*scale).setDisplaySize(box.w*scale,box.h*scale);
    this.label.setPosition(240,9+(box.y+box.h/2)*scale).setWordWrapWidth(box.w*scale-8,true);
    this.pageNumber.setText((this.state.index+1)+'/'+(this.kind==='end'?ENDING_PAGES.length:OPENING_PAGES.length));
    if(this.reduced)this.state={...this.state,visible:text.length};
    this.status.textContent=text;
  }
  this.label.setText(text.slice(0,this.state.visible));
  this.hint.setText(this.state.visible<text.length?'A · LEER TODO':'A · CONTINUAR');
 }
 update(_,delta){
  this.rq.input.update();
  const before=this.state.index;
  // A is a press edge (not down/held); each press either fills OR advances.
  if(!this.rq.input.down('a'))this.acceptArmed=true;
  if(this.acceptArmed&&this.rq.input.pressed('a')){
    this.acceptArmed=false;this.state=storyAccept(this.state);this.rq.sfx.uiSelect();
    if(this.state.finished){
      this.rq.input.clearAll();
      if(this.kind==='end')this.scene.start('VictoryScene',this.nextData);
      else this.scene.start('GameScene',{...this.nextData,levelId:1});
      return;
    }
    this.refresh(before!==this.state.index);
    return;
  }
  const next=tickStory(this.state,Math.min(delta,100));
  if(next.visible!==this.state.visible){this.state=next;this.refresh();}else this.state=next;
 }
}
