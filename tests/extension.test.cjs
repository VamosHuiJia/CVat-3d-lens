const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const directory=path.resolve(__dirname,'../extension');

async function popup({grant=true,registered=false,url='https://cvat.example:8443/tasks/1/jobs/2'}={}) {
    const calls=[], elements=Object.create(null);
    const element=id=>elements[id] || (elements[id]={disabled:true,textContent:'',addEventListener(event,handler){this[event]=handler;}});
    const context={URL,document:{getElementById:element},chrome:{
        tabs:{query:async()=>[{id:7,url}]},
        permissions:{request:async value=>{calls.push(['request',value]);return grant;},remove:async value=>{calls.push(['remove',value]);}},
        scripting:{
            getRegisteredContentScripts:async()=>registered?[{id:'existing'}]:[],
            registerContentScripts:async value=>calls.push(['register',value]),
            updateContentScripts:async value=>calls.push(['update',value]),
            unregisterContentScripts:async value=>calls.push(['unregister',value]),
            executeScript:async value=>calls.push(['execute',value]),
        },
    }};
    vm.runInNewContext(fs.readFileSync(path.join(directory,'popup.js'),'utf8'),context);
    await new Promise(resolve=>setImmediate(resolve));
    return {calls,elements};
}
test('extension manifest requests site access optionally and bundles identical shared sources',()=>{
    const manifest=JSON.parse(fs.readFileSync(path.join(directory,'manifest.json'),'utf8'));
    assert.equal(manifest.manifest_version,3);
    assert.deepEqual(manifest.permissions,['activeTab','scripting']);
    assert.equal(manifest.host_permissions,undefined);
    for(const filename of ['projection-config.js','ground-math.js','yaw-sync.js','auto-floor.js','contrast.js','camera-indicator.js']) {
        assert.equal(fs.readFileSync(path.join(directory,filename),'utf8'),fs.readFileSync(path.join(directory,'..',filename),'utf8'));
    }
});
test('enable requests only current hostname then registers ordered MAIN world scripts',async()=>{
    const {calls,elements}=await popup();
    await elements.enable.click();
    assert.equal(calls[0][0],'request');
    assert.equal(calls[0][1].origins[0],'https://cvat.example/*');
    assert.equal(calls[1][0],'register');
    const script=calls[1][1][0];
    assert.equal(script.world,'MAIN');
    assert.equal(script.persistAcrossSessions,true);
    assert.equal(script.js.join(','),'bootstrap.js,projection-config.js,ground-math.js,yaw-sync.js,auto-floor.js,contrast.js,camera-indicator.js');
    assert.equal(calls[2][0],'execute');assert.equal(calls[2][1].target.tabId,7);
});
test('declining permission does not inject or register scripts',async()=>{
    const {calls,elements}=await popup({grant:false});await elements.enable.click();
    assert.equal(calls.length,1);assert.match(elements.status.textContent,/Chưa được cấp quyền/);
});
test('enable updates existing registration and disable removes it before revoking site access',async()=>{
    const {calls,elements}=await popup({registered:true});await elements.enable.click();
    assert.equal(calls[1][0],'update');calls.length=0;
    await elements.disable.click();
    assert.equal(calls.map(v=>v[0]).join(','),'execute,unregister,remove');
    assert.equal(calls[0][1].world,'MAIN');
});
test('internal browser pages cannot enable extension injection',async()=>{
    const {calls,elements}=await popup({url:'chrome://extensions/'});
    assert.equal(elements.enable.disabled,true);
    await elements.enable.click();assert.equal(calls.length,0);
    assert.match(elements.status.textContent,/HTTP\/HTTPS/);
});
