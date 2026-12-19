'use strict';
const files=['bootstrap.js','projection-config.js','ground-math.js','yaw-sync.js','auto-floor.js','contrast.js','camera-indicator.js'];
const $=id=>document.getElementById(id);
let site;
function busy(value) {$('enable').disabled=value || !site;$('disable').disabled=value || !site;}
async function init() {
    try {
        const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
        const url=new URL(tab.url);
        if(!['http:','https:'].includes(url.protocol)) throw Error('Mở website CVAT bằng HTTP/HTTPS rồi bấm extension.');
        const pattern=`${url.protocol}//${url.hostname}/*`;
        site={tabId:tab.id,pattern,id:`cvat-${url.protocol}//${url.hostname}`};
        $('site').textContent=url.origin;
        const registered=await chrome.scripting.getRegisteredContentScripts({ids:[site.id]});
        $('status').textContent=registered.length?'Đã bật tự động trên website này.':'Chưa bật. Chỉ cấp quyền cho website bạn chọn.';
        busy(false);
    } catch(error) {$('status').textContent=error.message;}
}
$('enable').addEventListener('click',async()=>{
    if(!site)return;
    busy(true);
    try {
        // Keep request directly inside the click's user gesture.
        if(!await chrome.permissions.request({origins:[site.pattern]})) throw Error('Chưa được cấp quyền cho website này.');
        const script={id:site.id,matches:[site.pattern],js:files,world:'MAIN',runAt:'document_idle',persistAcrossSessions:true};
        const registered=await chrome.scripting.getRegisteredContentScripts({ids:[site.id]});
        if(registered.length)await chrome.scripting.updateContentScripts([script]);
        else await chrome.scripting.registerContentScripts([script]);
        await chrome.scripting.executeScript({target:{tabId:site.tabId},world:'MAIN',files});
        $('status').textContent='Đã bật. Mở job 3D để thấy nút 3D Tools; tự bật lại khi tải trang.';
    } catch(error) {$('status').textContent=error.message;}
    finally {busy(false);}
});
$('disable').addEventListener('click',async()=>{
    if(!site)return;
    busy(true);
    try {
        const registered=await chrome.scripting.getRegisteredContentScripts({ids:[site.id]});
        await chrome.scripting.executeScript({target:{tabId:site.tabId},world:'MAIN',func:()=>{
            if(window.CVATYawSync?.getState().busy)throw Error('Đợi đồng bộ góc Z hoàn tất trước khi tắt tool.');
            window.CVATAutoFloor?.destroy();window.CVATYawSync?.destroy();
            window.CVATCameraIndicator?.destroy();window.CVATPointContrast?.destroy();
            delete window.CVATGroundMath;
            delete window.CVATViewerToolsExtension;
        }});
        if(registered.length)await chrome.scripting.unregisterContentScripts({ids:[site.id]});
        await chrome.permissions.remove({origins:[site.pattern]});
        $('status').textContent='Đã tắt và gỡ tool ở tab này. Các tab khác áp dụng sau khi tải lại.';
    } catch(error) {$('status').textContent=error.message;}
    finally {busy(false);}
});
init();
