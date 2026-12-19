// Load the built extension in a real Chromium profile. Test-only host permission
// avoids automating a browser permission prompt; popup permission flow is unit-tested.
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const http=require('node:http');
const assert=require('node:assert/strict');
const {chromium}=require(process.env.CVAT_TEST_PLAYWRIGHT_MODULE || 'playwright');
const folder=fs.mkdtempSync(path.join(os.tmpdir(),'cvat-extension-smoke-'));
const files=['bootstrap.js','projection-config.js','ground-math.js','yaw-sync.js','auto-floor.js','contrast.js','camera-indicator.js'];
const source=path.resolve(__dirname,'../extension');
const manifest=JSON.parse(fs.readFileSync(path.join(source,'manifest.json'),'utf8'));
manifest.host_permissions=['http://127.0.0.1/*'];
manifest.background={service_worker:'smoke-worker.js'};
for(const file of fs.readdirSync(source))fs.copyFileSync(path.join(source,file),path.join(folder,file));
fs.writeFileSync(path.join(folder,'manifest.json'),JSON.stringify(manifest));
fs.writeFileSync(path.join(folder,'smoke-worker.js'),'chrome.runtime.onInstalled.addListener(() => {});');
const fixture=`<!doctype html><meta charset="utf-8"><style>
.cvat-context-image-wrapper{position:absolute;left:20px;top:80px;width:200px;height:120px}
.cvat-context-image-title{height:20px}.cvat-context-image-wrapper>canvas{width:200px;height:100px}
</style><div class="cvat-player-filename-wrapper">frame.pcd</div>
<div class="cvat-canvas3d-perspective"><canvas id="perspective"></canvas></div>
<div class="cvat-context-image-wrapper"><div class="cvat-context-image-title">front.jpg</div><canvas width="200" height="100"></canvas></div>
<script>
class Color{constructor(value){this.value=value;this.isColor=true}clone(){return new Color(this.value)}copy(other){this.value=other.value;return this}set(value){this.value=value;return this}multiplyScalar(value){this.value*=value;return this}}
window.annotations=[{data:{clientID:1,points:[0.4,0,2,0.2,0.3,0.4,0.3,0.4,0.5]}}];
window.originalAnnotations=JSON.stringify(annotations);
document.getElementById('perspective').getDrawnObjects=()=>annotations;
document.getElementById('perspective').scene={isScene:true,background:new Color(0),traverse(fn){}};
</script>`;
const server=http.createServer((request,response)=>{response.writeHead(200,{'Content-Type':'text/html'});response.end(fixture);});
(async()=>{
    let context;
    try {
        await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
        context=await chromium.launchPersistentContext('',{headless:true,viewport:{width:1200,height:800},
            ...(process.env.CVAT_TEST_BROWSER?{executablePath:process.env.CVAT_TEST_BROWSER}:{}),
            args:[`--disable-extensions-except=${folder}`,`--load-extension=${folder}`]});
        const worker=context.serviceWorkers()[0] || await context.waitForEvent('serviceworker');
        const extensionID=new URL(worker.url()).host;
        const page=await context.newPage();
        const errors=[];page.on('pageerror',error=>errors.push(error.message));
        await worker.evaluate(async files=>chrome.scripting.registerContentScripts([{id:'smoke',matches:['http://127.0.0.1/*'],js:files,world:'MAIN',runAt:'document_idle',persistAcrossSessions:true}]),files);
        const url=`http://127.0.0.1:${server.address().port}/tasks/7/jobs/9`;
        await page.goto(url);
        await page.waitForFunction(()=>window.CVATCameraIndicator?.version==='2.3.0');
        assert.equal(await page.locator('#cvat-point-contrast').count(),1);
        await page.evaluate(()=>{
            CVATCameraIndicator.importCalibration({coordinateSystem:'left-down-out',cameras:{front:{K:[[100,0,100],[0,100,50],[0,0,1]],T:[[1,0,0,0],[0,1,0,0],[0,0,1,0]],size:[200,100]}}});
            CVATCameraIndicator.configureSystems('down-right-out','left-down-out');
        });
        const projected=await page.locator('#cvat-camera-indicator-overlay circle').evaluate(node=>[Number(node.getAttribute('cx')),Number(node.getAttribute('cy'))]);
        assert.deepEqual(projected,[100,70]);
        assert.equal(await page.evaluate(()=>JSON.stringify(annotations)===originalAnnotations),true);
        await page.reload();
        await page.waitForFunction(()=>document.querySelector('#cvat-camera-indicator-overlay circle'));
        assert.equal(await page.evaluate(()=>CVATCameraIndicator.getConfiguration().sourceSystem),'down-right-out');
        await worker.evaluate(async({files,tabURL})=>{
            const tabs=await chrome.tabs.query({url:tabURL});
            await chrome.scripting.executeScript({target:{tabId:tabs[0].id},world:'MAIN',files});
        },{files,tabURL:url});
        assert.equal(await page.locator('#cvat-point-contrast').count(),1);
        assert.equal(await page.locator('#cvat-camera-indicator-overlay').count(),1);
        assert.equal(await page.evaluate(()=>CVATAutoFloor.getState().enabled),false);
        assert.equal(await page.evaluate(()=>CVATYawSync.version),'2.3.0');
        // Extension pages and popup scripts also parse and run in Chromium.
        const popup=await context.newPage();await popup.goto(`chrome-extension://${extensionID}/popup.html`);
        await popup.waitForFunction(()=>!document.getElementById('status').textContent.includes('Đang'));
        assert.equal(await popup.locator('#enable').count(),1);
        await worker.evaluate(async()=>chrome.scripting.unregisterContentScripts({ids:['smoke']}));
        await page.reload();
        assert.equal(await page.evaluate(()=>typeof window.CVATCameraIndicator),'undefined');
        assert.deepEqual(errors,[]);
        console.log('PASS: Chromium loaded MV3 extension; MAIN world injection, projection, persistence after reload, duplicate prevention, popup loading and unregister verified.');
    } catch(error) {console.error(error);process.exitCode=1;}
    finally {
        if(context)await context.close();server.close();
        const resolved=path.resolve(folder),parent=path.resolve(os.tmpdir());
        if(path.dirname(resolved)!==parent || !path.basename(resolved).startsWith('cvat-extension-smoke-'))throw Error('Unexpected temporary extension path');
        fs.rmSync(resolved,{recursive:true,force:true});
    }
})();
