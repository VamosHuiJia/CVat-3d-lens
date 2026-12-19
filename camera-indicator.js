/* Local CVAT 2.74.1 / 2.83.0 / 2.84.0 display overlay. No annotation or image writes. */
(() => {
    'use strict';
    if (window.CVATCameraIndicator) return;
    const VERSION = '2.2.0';
    const KEY = 'cvat-camera-overlay-v2';
    const CONFIG_KEY = 'cvat-projection-projects-v1';
    const configAPI = window.CVATProjectionConfig;
    let repository = {profiles:{},tasks:{}};
    try {
        const saved=JSON.parse(localStorage.getItem(CONFIG_KEY));
        if(saved) {
            for(const [id,value] of Object.entries(saved.profiles || {})) repository.profiles[id]=configAPI.profile(value);
            for(const [id,value] of Object.entries(saved.tasks || {})) repository.tasks[id]=configAPI.configuration(value);
        }
    } catch (_) { repository={profiles:{},tasks:{}}; }
    const defaults = { enabled: true, mode: 'wireframe', scope: 'all', labels: true };
    function normalize(value = {}) {
        return {
            enabled: typeof value.enabled === 'boolean' ? value.enabled : defaults.enabled,
            mode: value.mode === 'center' ? 'center' : 'wireframe',
            scope: value.scope === 'selected' ? 'selected' : 'all',
            labels: typeof value.labels === 'boolean' ? value.labels : defaults.labels,
        };
    }
    let settings;
    try { settings = normalize(JSON.parse(localStorage.getItem(KEY)) || {}); }
    catch (_) { settings = { ...defaults }; }
    const state = { clientID: null, transient: null, calibration: null, error: '', count: 0, message: 'Đang tải calibration', destroyed: false };
    const taskID = () => location.pathname.match(/^\/tasks\/(\d+)\/jobs\//)?.[1];
    const taskKey = () => taskID()?`task:${taskID()}`:`page:${location.pathname}`;
    const activeConfig = () => configAPI.configuration(repository.tasks[taskKey()]);
    function activeProfile(config=activeConfig()) {
        if(config.profile==='auto') return state.calibration?.tasks?.[taskID()] || state.calibration;
        if(config.profile==='default') return state.calibration;
        if(config.profile.startsWith('task:')) return state.calibration?.tasks?.[config.profile.slice(5)];
        return Object.hasOwn(repository.profiles,config.profile)?repository.profiles[config.profile]:null;
    }
    function persist(next) {
        try { localStorage.setItem(CONFIG_KEY,JSON.stringify(next)); }
        catch (_) { throw Error('Không lưu được cấu hình trong trình duyệt; kiểm tra dung lượng bộ nhớ cục bộ.'); }
        repository=next;
    }
    function configure(patch) {
        const current=activeConfig();
        const reset=patch.profile && patch.profile!==current.profile ? {...configAPI.identity(),sourceSystem:null,targetSystem:null} : {};
        if(patch.axes && !Object.hasOwn(patch,'sourceSystem')) patch={...patch,sourceSystem:null,targetSystem:null};
        const config=configAPI.configuration({...current,...reset,...patch});
        if(config.profile!=='auto' && !activeProfile(config)) throw Error('Không tìm thấy bộ calibration đã chọn.');
        persist({...repository,tasks:{...repository.tasks,[taskKey()]:config}});
        signature='';reconcile();
    }
    function importCalibration(input) {
        if(typeof input==='string') {
            if(input.length>2*1024*1024) throw Error('File calibration tối đa 2 MB.');
            input=JSON.parse(input);
        }
        if(input?.profile && input.schema!==2) throw Error('Cấu hình xuất cần schema 2.');
        const profile=configAPI.profile(input?.profile || input);
        const id=`custom:${Date.now()}-${Math.random().toString(36).slice(2,9)}`;
        const config=configAPI.configuration({...configAPI.identity(),...(input?.configuration || {}),profile:id});
        persist({profiles:{...repository.profiles,[id]:profile},tasks:{...repository.tasks,[taskKey()]:config}});
        state.error='';signature='';reconcile();return id;
    }
    function getConfiguration() {
        const config=activeConfig(),profile=activeProfile(config);
        const sameAxes=config.axes.every((axis,i)=>axis===['+x','+y','+z'][i]);
        return {...config,task:taskID() || null,name:profile?.name || 'Calibration mặc định',
            sourceSystem:config.sourceSystem || (sameAxes?profile?.coordinateSystem:null) || null,
            targetSystem:config.targetSystem || profile?.coordinateSystem || null,
            systems:configAPI.systems,
            sequences:Object.keys(profile?.sequences || {}),singleSequence:!!profile?.cameras,
            presets:configAPI.presets,
            profiles:[{id:'auto',name:'Tự động theo task'},
                ...(state.calibration?[{id:'default',name:state.calibration.name || 'x-trái · y-dưới · z-ra màn hình'}]:[]),
                ...Object.entries(state.calibration?.tasks || {}).map(([id,p])=>({id:`task:${id}`,name:`${p.name} (task ${id})`})),
                ...Object.entries(repository.profiles).map(([id,p])=>({id,name:p.name}))]};
    }
    const overlay = document.createElement('div');
    overlay.id = 'cvat-camera-indicator-overlay';
    overlay.style.cssText = 'position:fixed;inset:0;z-index:9998;pointer-events:none;overflow:hidden';
    const SVG = 'http://www.w3.org/2000/svg';
    function svg(name, attrs) {
        const node = document.createElementNS(SVG, name);
        for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
        return node;
    }
    const edges = [[0,1],[1,2],[2,3],[3,0],[4,5],[5,6],[6,7],[7,4],[0,4],[1,5],[2,6],[3,7]];
    function corners(points) {
        if (!points || points.length < 9 || !points.slice(0,9).every(Number.isFinite)) return [];
        const [cx,cy,cz,rx,ry,rz,sx,sy,sz] = points;
        const a=Math.cos(rx), b=Math.sin(rx), c=Math.cos(ry), d=Math.sin(ry), e=Math.cos(rz), f=Math.sin(rz);
        // THREE.Euler XYZ, as used by CVAT's BoxGeometry(1,1,1).
        const rotation = [[c*e,-c*f,d],[a*f+b*e*d,a*e-b*f*d,-b*c],[b*f-a*e*d,b*e+a*f*d,a*c]];
        return [[-1,-1,-1],[1,-1,-1],[1,1,-1],[-1,1,-1],[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1]].map(([x,y,z]) => {
            const p=[x*sx/2,y*sy/2,z*sz/2];
            return rotation.map((row,i) => row.reduce((sum,v,j) => sum+v*p[j],0)+[cx,cy,cz][i]);
        });
    }
    function cameraPoint(point, camera, transform) {
        if(transform) point=configAPI.transformPoint(point,transform);
        return camera.T.map(row => row[0]*point[0]+row[1]*point[1]+row[2]*point[2]+row[3]);
    }
    function projectCamera(point, camera, bounded = true) {
        const [x,y,z] = point;
        if (z < 0.3-1e-9) return null;
        const a=x/z, b=y/z, r=a*a+b*b;
        if (camera.r2max != null && r > camera.r2max) return null;
        const [k1,k2,p1,p2,k3]=camera.D;
        const radial=1+k1*r+k2*r*r+k3*r*r*r;
        const ad=a*radial+2*p1*a*b+p2*(r+2*a*a);
        const bd=b*radial+p1*(r+2*b*b)+2*p2*a*b;
        const u=camera.K[0][0]*ad+camera.K[0][1]*bd+camera.K[0][2];
        const v=camera.K[1][0]*ad+camera.K[1][1]*bd+camera.K[1][2];
        if (![u,v].every(Number.isFinite)) return null;
        return !bounded || (u>=0 && u<camera.size[0] && v>=0 && v<camera.size[1]) ? [u,v] : null;
    }
    const project = (point,camera,bounded=true,transform=null) => projectCamera(cameraPoint(point,camera,transform),camera,bounded);
    // Liang-Barsky clip retains edges crossing the image with both ends outside.
    function clipLine(a,b,width,height) {
        const dx=b[0]-a[0], dy=b[1]-a[1];
        const p=[-dx,dx,-dy,dy], q=[a[0],width-a[0],a[1],height-a[1]];
        let low=0, high=1;
        for (let i=0;i<4;i++) {
            if (Math.abs(p[i])<1e-12) { if (q[i]<0) return null; }
            else {
                const t=q[i]/p[i];
                if (p[i]<0) low=Math.max(low,t); else high=Math.min(high,t);
                if (low>high) return null;
            }
        }
        return [[a[0]+low*dx,a[1]+low*dy],[a[0]+high*dx,a[1]+high*dy]];
    }
    function projectEdges(points,camera,transform=null) {
        const vertices=corners(points).map(p => cameraPoint(p,camera,transform));
        if (!vertices.length) return [];
        const pieces=[];
        for (const [i,j] of edges) {
            let a=vertices[i], b=vertices[j];
            if (a[2]<0.3 && b[2]<0.3) continue;
            if (a[2]<0.3 || b[2]<0.3) {
                const t=(0.3-a[2])/(b[2]-a[2]);
                const cut=a.map((v,k) => v+t*(b[k]-v));
                if (a[2]<0.3) a=cut; else b=cut;
            }
            let previous=null;
            for (let step=0;step<=12;step++) {
                const pixel=projectCamera(a.map((v,k) => v+(b[k]-v)*step/12),camera,false);
                if (pixel && previous) {
                    const line=clipLine(previous,pixel,...camera.size);
                    if (line) pieces.push(line);
                }
                previous=pixel;
            }
        }
        return pieces;
    }
    function perspectiveCanvas() {
        return [...document.querySelectorAll('.cvat-canvas3d-perspective canvas')]
            .find(canvas => typeof canvas.getDrawnObjects === 'function');
    }
    function currentTargets() {
        const canvas=perspectiveCanvas();
        if (!canvas) return [];
        const targets=[];
        for (const object of canvas.getDrawnObjects()) {
            const data=object.state || object.data;
            if (!data || data.hidden || data.outside || object.cuboid?.perspective?.visible===false) continue;
            const clientID=object.data?.clientID ?? data.clientID;
            const selected=clientID===state.clientID;
            const points=selected && state.transient ? state.transient : data.points;
            if (points?.length>=3 && points.slice(0,3).every(Number.isFinite)) targets.push({clientID,selected,points});
        }
        if (state.clientID===null && state.transient) targets.push({clientID:null,selected:true,points:state.transient});
        return targets.filter(t => settings.scope==='all' || t.selected).sort((a,b) => Number(a.selected)-Number(b.selected));
    }
    const frameFilename = () => document.querySelector('.cvat-player-filename-wrapper')?.textContent?.trim() || '';
    let signature='';
    function reconcile() {
        if (state.destroyed) return;
        const config=activeConfig(),profile=activeProfile(config);
        const {key:sequence,cameras}=configAPI.sequenceFor(profile,frameFilename(),config.sequence);
        const targets=currentTargets();
        const panes=[];
        if (settings.enabled && cameras) {
            document.querySelectorAll('.cvat-context-image-wrapper').forEach(wrapper => {
                if (wrapper.querySelector('.ant-spin, .cvat-context-image-overlay')) return;
                const title=wrapper.querySelector('.cvat-context-image-title')?.textContent?.trim() || '';
                const matched=configAPI.cameraFor(title,cameras);
                if(!matched) return;
                const {name,camera}=matched;
                const viewport=wrapper.querySelector('.cvat-context-image-viewport');
                const canvas=viewport?.querySelector('.cvat-context-image-canvas') || wrapper.querySelector(':scope > canvas');
                if (!canvas || !camera || !canvas.width || !canvas.height) return;
                const rect=canvas.getBoundingClientRect();
                if (!rect.width || !rect.height || !canvas.getClientRects().length || getComputedStyle(canvas).visibility==='hidden') return;
                const scale=Math.min(rect.width/canvas.width,rect.height/canvas.height);
                const width=canvas.width*scale, height=canvas.height*scale;
                const left=rect.left+(rect.width-width)/2, top=rect.top+(rect.height-height)/2;
                // 2.84's image plane can be zoomed/panned beyond its viewport.
                // Keep the image coordinates, but crop the SVG to the visible area.
                const bounds=(viewport || wrapper).getBoundingClientRect();
                const clipLeft=Math.max(0,left,bounds.left), clipTop=Math.max(0,top,bounds.top);
                const clipWidth=Math.min(innerWidth,left+width,bounds.right)-clipLeft;
                const clipHeight=Math.min(innerHeight,top+height,bounds.bottom)-clipTop;
                if (clipWidth<=0 || clipHeight<=0) return;
                // Fullscreen grid tiles may cover other still-mounted camera panes.
                const hit=document.elementsFromPoint(clipLeft+clipWidth/2,clipTop+clipHeight/2)
                    .find(node => !node.closest('#cvat-point-contrast, #cvat-camera-indicator-overlay'));
                if (!hit || !wrapper.contains(hit)) return;
                panes.push({name,camera,left,top,width,height,clipLeft,clipTop,clipWidth,clipHeight});
            });
        }
        state.message=!profile ? 'Chọn hoặc nạp calibration của dự án' : !cameras ? 'Thiếu calibration cho sequence; chọn sequence hoặc nạp JSON' :
            !panes.length ? 'Mở ảnh camera có tên khớp calibration' : settings.scope==='selected' && !targets.length ? 'Chọn một box để xem' : `${panes.length} camera · ${profile.name || 'Calibration mặc định'}`;
        const next=JSON.stringify([settings,taskKey(),config,sequence,targets,panes.map(({camera,...geometry}) => geometry)]);
        if (next===signature) return;
        signature=next; state.count=0; overlay.replaceChildren();
        for (const pane of panes) {
            const {camera,name,left,top,width,height,clipLeft,clipTop,clipWidth,clipHeight}=pane;
            const layer=svg('svg',{width:clipWidth,height:clipHeight,viewBox:`${clipLeft-left} ${clipTop-top} ${clipWidth} ${clipHeight}`,'aria-hidden':'true','data-camera':name});
            layer.style.cssText=`position:fixed;left:${clipLeft}px;top:${clipTop}px;overflow:hidden;pointer-events:none`;
            const sx=width/camera.size[0], sy=height/camera.size[1];
            for (const target of targets) {
                const center=project(target.points,camera,true,config);
                const lines=settings.mode==='wireframe' ? projectEdges(target.points,camera,config) : [];
                if (!center && !lines.length) continue;
                const color=target.selected ? '#00e5ff' : '#75f59b';
                const group=svg('g',{'data-client-id':target.clientID ?? '', 'data-kind':target.selected?'selected':'boxed'});
                if (lines.length) {
                    const path=lines.map(([a,b]) => `M${a[0]*sx},${a[1]*sy}L${b[0]*sx},${b[1]*sy}`).join('');
                    group.append(svg('path',{d:path,fill:'none',stroke:'#001018','stroke-width':target.selected?4:3,opacity:0.8}),
                        svg('path',{d:path,fill:'none',stroke:color,'stroke-width':target.selected?2:1.2}));
                }
                const anchor=center || lines[0][0];
                const x=anchor[0]*sx, y=anchor[1]*sy;
                if (center) {
                    group.append(svg('circle',{cx:x,cy:y,r:target.selected?7:3,fill:target.selected?'#00101866':color,stroke:color,'stroke-width':1.5}));
                    if (target.selected) group.append(svg('path',{d:`M${x-10},${y}h20M${x},${y-10}v20`,stroke:color,'stroke-width':1.3}));
                }
                if (settings.labels) {
                    const label=svg('text',{x:Math.max(3,Math.min(width-65,x+10)),y:Math.max(14,Math.min(height-3,y-7)),fill:color,stroke:'#001018','stroke-width':3,'paint-order':'stroke','font-size':11,'font-family':'system-ui,sans-serif','font-weight':600});
                    label.textContent=`${target.selected?'CHỌN ':''}${target.clientID===null?'MỚI':`#${target.clientID}`}`;
                    group.append(label);
                }
                layer.append(group); state.count++;
            }
            overlay.append(layer);
        }
    }
    function select(clientID,points=null) {
        state.clientID=Number.isInteger(clientID)?clientID:null;
        state.transient=points?.length>=3?[...points]:null;
        reconcile();
    }
    const onSelected=e => select(e.detail?.clientID);
    const onDrawn=e => select(null,e.detail?.state?.points);
    const onEdited=e => select(e.detail?.state?.clientID ?? state.clientID,e.detail?.points);
    const onSetup=() => {state.transient=null;signature='';reconcile();};
    const handlers={'canvas.selected':onSelected,'canvas.drawn':onDrawn,'canvas.edited':onEdited,'canvas.setup':onSetup};
    let tracked=null, timer=null, lastSidebar=null;
    const controller=new AbortController();
    function tick() {
        const canvas=perspectiveCanvas();
        if (canvas!==tracked) {
            for (const [event,handler] of Object.entries(handlers)) tracked?.removeEventListener(event,handler);
            tracked=canvas;
            for (const [event,handler] of Object.entries(handlers)) tracked?.addEventListener(event,handler);
            state.clientID=null;state.transient=null;lastSidebar=null;
        }
        const active=document.querySelector('.cvat-objects-sidebar-state-active-item[id^="cvat-objects-sidebar-state-item-"]');
        const sidebar=active?Number(active.id.match(/(\d+)$/)?.[1]):null;
        if (sidebar!==lastSidebar) {lastSidebar=sidebar;select(sidebar);}
        reconcile();
    }
    async function mount() {
        if (state.destroyed) return;
        document.body.append(overlay);
        timer=setInterval(tick,100);tick();
        // A portable extension has no server-side /point-contrast endpoint.
        if(window.CVATViewerToolsExtension) return;
        try {
            const response=await fetch('/point-contrast/projection.json?v=2',{cache:'no-store',signal:controller.signal});
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const data=await response.json();
            if (data.schema!==1 || !data.sequences) throw new Error('Sai định dạng calibration');
            if (!state.destroyed) {state.calibration=data;signature='';tick();}
        } catch(error) {if (!state.destroyed) state.error=`Không tải được calibration: ${error.message}`;}
    }
    window.CVATCameraIndicator=Object.freeze({
        version:VERSION,project,corners,projectEdges,select,refresh:() => {signature='';tick();},
        getConfiguration,configure,importCalibration,
        configureSystems(sourceSystem,targetSystem) {
            configure({axes:configAPI.axesBetween(sourceSystem,targetSystem),sourceSystem,targetSystem});
        },
        exportCalibration() {
            const profile=activeProfile();
            if(!profile) throw Error('Chưa có calibration để xuất.');
            // Do not include other task IDs or other task profiles in this export.
            const {tasks,...exported}=profile;
            delete exported.schema;
            return {schema:2,profile:exported,configuration:{...activeConfig(),profile:'auto'}};
        },
        resetConfiguration() {
            const tasks={...repository.tasks};delete tasks[taskKey()];
            persist({...repository,tasks});signature='';reconcile();
        },
        removeCalibration() {
            const id=activeConfig().profile;
            if(!Object.hasOwn(repository.profiles,id)) throw Error('Chỉ xóa được bộ calibration tự nạp.');
            const profiles={...repository.profiles};delete profiles[id];
            const tasks=Object.fromEntries(Object.entries(repository.tasks).filter(([,value])=>value.profile!==id));
            persist({profiles,tasks});signature='';reconcile();
        },
        getState:() => ({...settings,clientID:state.clientID,count:state.count,message:state.message,error:state.error}),
        setSettings(patch) {settings=normalize({...settings,...patch});try{localStorage.setItem(KEY,JSON.stringify(settings));}catch(_){} signature='';reconcile();},
        destroy() {
            state.destroyed=true;controller.abort();clearInterval(timer);
            document.removeEventListener('DOMContentLoaded',mount);
            for (const [event,handler] of Object.entries(handlers)) tracked?.removeEventListener(event,handler);
            overlay.remove();delete window.CVATCameraIndicator;
        },
    });
    if (document.readyState==='loading') document.addEventListener('DOMContentLoaded',mount,{once:true});else mount();
})();
