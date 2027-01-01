import { DesktopStorageAdapter } from '../frontend/src/adapters/desktopStorage.js';
import { SAVE_KEY, createDefaultSave, recordLevelCompletion } from '../frontend/src/domain/save.js';
import { InputManager } from '../frontend/src/phaser/input/inputManager.js';
import { createKonamiState, feedKonamiInput, lockKonamiIfTravelled } from '../frontend/src/domain/konami.js';

const store = new Map();
let native = null;
let failWrite = false;
const events = new Map();
globalThis.window = {
  localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k,v) => store.set(k,String(v)), removeItem: k => store.delete(k) },
  addEventListener: (k,fn)=>events.set(k,fn), removeEventListener: (k)=>events.delete(k),
  __TAURI__: {core: {invoke: async (cmd,args) => {
    if (cmd === 'read_game_save') return native;
    if (cmd === 'write_game_save') { if(failWrite) throw Error('simulated disk'); native=args.data; return; }
    throw Error('Unexpected command: '+cmd);
  }}}
};
globalThis.document = {hidden:false,addEventListener(){},removeEventListener(){}};
globalThis.console = {warn(){}};
let gamepads = [];
let denyPads = false;
globalThis.navigator = {getGamepads(){ if(denyPads)throw Error('NotAllowed'); return gamepads; }};
let tests = 0;
function assert(test, message) {
  if (!test) throw Error(message);
  print('PASS '+message); tests++;
}

let save = createDefaultSave();
let nativeAdapter = await DesktopStorageAdapter.create();
assert(nativeAdapter.getItem(SAVE_KEY)===null,'Fresh start is empty');
const a = JSON.stringify(recordLevelCompletion(save,1,1234,false,null,2).save);
const b = JSON.stringify(recordLevelCompletion(JSON.parse(a),2,2345,true,'dog',3).save);
nativeAdapter.setItem(SAVE_KEY,a);
nativeAdapter.setItem(SAVE_KEY,b);
await nativeAdapter.pending;
assert(native===b,'Ordered native writes preserve newest record');
assert(store.get(SAVE_KEY)===b,'Local recovery mirror matches latest save');
store.delete(SAVE_KEY);
let reopened=await DesktopStorageAdapter.create();
assert(reopened.getItem(SAVE_KEY)===b,'Reopen restores native records even without WebView storage');
const parsed=JSON.parse(reopened.getItem(SAVE_KEY));
assert(parsed.recordsNormal[1]===1234 && parsed.recordsAssisted[2]===2345,'Normal and diamond time records stay separate');
failWrite=true;
reopened.setItem(SAVE_KEY,a); await reopened.pending;
assert(native===b && store.get(SAVE_KEY)===a,'Failed write retains local mirror');
failWrite=false;
let recovered=await DesktopStorageAdapter.create(); await recovered.pending;
assert(native===a && recovered.getItem(SAVE_KEY)===a,'Pending mirror repairs interrupted native write');

const input=new InputManager();
const press=(code)=>{ events.get('keydown')({code,repeat:false,preventDefault(){}}); input.update(); };
const release=(code)=>{events.get('keyup')({code});input.update();};
press('ArrowRight'); assert(input.down('right'),'Keyboard arrow moves right');release('ArrowRight');
press('Space');assert(input.pressed('b'),'Space maps to SNES B jump');release('Space');
press('KeyX');assert(input.pressed('y'),'X keyboard maps to SNES Y attack');release('KeyX');
press('Enter');assert(input.pressed('a'),'Enter maps to SNES A nugget/dialogue');release('Enter');
press('KeyV');assert(input.pressed('x'),'V maps to companion SNES X');release('KeyV');
events.get('keydown')({code:'KeyQ',metaKey:true,repeat:false,preventDefault(){throw Error('Native shortcut intercepted')}});
input.update();assert(!input.down('x'),'macOS Cmd shortcuts not consumed');

const btns=Array.from({length:16},()=>({pressed:false}));
gamepads=[{connected:true,buttons:btns,axes:[0,0]}];
btns[0].pressed=true;btns[15].pressed=true;
input.update(); assert(input.down('b') && input.down('right'),'Standard gamepad B + right simultaneous');
btns[0].pressed=false;btns[15].pressed=false;btns[3].pressed=true;input.update();
assert(input.pressed('x'),'Standard gamepad top face X companion');
denyPads=true;input.update();assert(!input.down('x'),'Gamepad denial degrades gracefully');
input.destroy();

let k=createKonamiState();
for(const key of ['up','up','down','down','left','right','left','right','b','a'])k=feedKonamiInput(k,key).state;
assert(k.activated,'Exact SNES Konami code survives desktop adapter');
let locked=lockKonamiIfTravelled(createKonamiState(),10000);
assert(locked.lockedOut,'Konami disabled after advancing');
print(tests+' desktop tests completed');
