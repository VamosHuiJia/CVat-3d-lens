/* CVAT viewer controls. Display settings plus explicit ground/track edit actions. */
(() => {
    'use strict';
    if (window.CVATPointContrast) return;

    const VERSION = '2.3.0';
    const STORAGE_KEY = 'cvat-point-contrast-v1';
    const DEFAULTS = Object.freeze({
        enabled: true, mode: 'bright', size: 2, gain: 4,
        pointColor: '#e6f4ff', background: '#000000',
    });
    const materials = new Map();
    const backgrounds = new Map();
    const bounded = (value, fallback, min, max) => (
        typeof value === 'number' && Number.isFinite(value) ? Math.max(min, Math.min(max, value)) : fallback
    );
    const hex = (value, fallback) => /^#[0-9a-f]{6}$/i.test(value || '') ? value : fallback;
    function normalize(value = {}) {
        return {
            enabled: typeof value.enabled === 'boolean' ? value.enabled : DEFAULTS.enabled,
            mode: value.mode === 'intensity' ? 'intensity' : 'bright',
            size: bounded(value.size, DEFAULTS.size, 1, 6),
            gain: bounded(value.gain, DEFAULTS.gain, 1, 12),
            pointColor: hex(value.pointColor, DEFAULTS.pointColor),
            background: hex(value.background, DEFAULTS.background),
        };
    }
    let settings;
    try { settings = normalize(JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}); }
    catch (_) { settings = { ...DEFAULTS }; }

    const host = document.createElement('div');
    host.id = 'cvat-point-contrast';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `
      <style>
        :host { all: initial; position: fixed; right: 18px; bottom: 18px; z-index: 10000;
          font: 13px/1.45 system-ui, sans-serif; color: #e6edf7; }
        :host([hidden]), [hidden] { display: none !important; }
        * { box-sizing: border-box; }
        button, select, input { font: inherit; }
        button { cursor: pointer; border: 1px solid #40516b; border-radius: 7px;
          background: #172439; color: #edf4ff; padding: 7px 11px; }
        button:hover { background: #263b58; }
        button:focus-visible, input:focus-visible, select:focus-visible {
          outline: 2px solid #77cfff; outline-offset: 3px; }
        #launcher { float: right; box-shadow: 0 2px 12px #0005; }
        #panel { width: min(380px, calc(100vw - 36px)); max-height: calc(100vh - 90px); overflow: auto; margin-bottom: 9px; padding: 15px; background: #101927;
          border: 1px solid #40516b; border-radius: 10px; box-shadow: 0 8px 30px #0006; }
        header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
        header strong { font-size: 15px; } #close { border: 0; padding: 1px 7px; font-size: 20px; }
        label { display: block; margin-top: 12px; } .enable { margin-top: 0; }
        input[type=checkbox] { accent-color: #80d4ff; margin-right: 7px; }
        input[type=range] { width: 100%; accent-color: #80d4ff; margin: 6px 0 0; }
        select { margin-top: 5px; width: 100%; background: #172439; color: #edf4ff;
          border: 1px solid #40516b; border-radius: 5px; padding: 6px; }
        input[type=number] { width: 100%; padding: 5px; color: #edf4ff; background: #172439; border: 1px solid #40516b; border-radius: 5px; }
        details { margin-top: 12px; } summary { cursor: pointer; color: #bdeaff; }
        .config-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
        .config-actions button { padding: 5px 8px; font-size: 12px; }
        .triple { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 7px; }
        #camera-config-error { color: #ffb0a8; font-size: 12px; }
        .colors { display: flex; gap: 18px; } .colors label { flex: 1; }
        input[type=color] { display: block; width: 100%; height: 29px; margin-top: 6px;
          padding: 1px; background: #172439; border: 1px solid #40516b; border-radius: 4px; }
        output { float: right; color: #80d4ff; font-variant-numeric: tabular-nums; }
        .note, #status { color: #a8b8cc; font-size: 12px; margin: 11px 0 0; }
        footer { display: flex; justify-content: space-between; align-items: center; margin-top: 13px; }
        #status { margin: 0; } [disabled] { opacity: .45; }
        nav { display: flex; gap: 6px; margin-bottom: 14px; }
        nav button { flex: 1; padding: 8px; font-size: 12px; }
        nav button[aria-selected=true] { background: #254969; border-color: #80d4ff; color: #bdeaff; }
        .legend { display: flex; gap: 14px; margin-top: 12px; font-size: 12px; }
        .green { color: #75f59b; } .cyan { color: #00e5ff; }
        .axis-previews { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
        .axis-previews figure { margin: 0; background: #172439; border-radius: 6px; padding: 6px; text-align: center; }
        .axis-previews svg { width: 100%; height: 100px; }
        .axis-previews figcaption { font-size: 11px; color: #a8b8cc; }
        #camera-axis-summary { color: #bdeaff; overflow-wrap: anywhere; }
      </style>
      <section id="panel" aria-label="Công cụ hiển thị 3D" hidden>
        <header><strong>3D Tools</strong><button id="close" aria-label="Đóng công cụ">×</button></header>
        <nav role="tablist" aria-label="Chọn chức năng">
          <button id="tab-contrast" role="tab" aria-selected="true" aria-controls="contrast-page">3D contrast</button>
          <button id="tab-camera" role="tab" aria-selected="false" aria-controls="camera-page" tabindex="-1">Box → ảnh 2D</button>
          <button id="tab-edit" role="tab" aria-selected="false" aria-controls="edit-page" tabindex="-1">Mặt đất / góc Z</button>
        </nav>
        <div id="contrast-page" role="tabpanel" aria-labelledby="tab-contrast">
        <label class="enable"><input id="enabled" type="checkbox">Enhance 3D points</label>
        <label for="mode">Point appearance</label>
        <select id="mode"><option value="bright">Bright points</option><option value="intensity">Boost original intensity</option></select>
        <label for="size">Point size <output id="size-value"></output></label>
        <input id="size" type="range" min="1" max="6" step="0.5">
        <label for="gain">Intensity gain <output id="gain-value"></output></label>
        <input id="gain" type="range" min="1" max="12" step="0.5">
        <div class="colors"><label for="pointColor">Points<input id="pointColor" type="color"></label>
          <label for="background">Background<input id="background" type="color"></label></div>
        <p class="note">Bright points use one color. Use original intensity when comparing reflectance. Switch off to compare with CVAT’s original display.</p>
        <footer><span id="status" role="status"></span><button id="reset">Reset</button></footer>
        </div>
        <div id="camera-page" role="tabpanel" aria-labelledby="tab-camera" hidden>
          <label class="enable"><input id="camera-enabled" type="checkbox">Chiếu box lên ảnh camera</label>
          <label for="camera-profile">Calibration của dự án</label>
          <select id="camera-profile"><option value="auto">Tự động theo task</option></select>
          <div class="config-actions">
            <button id="camera-import">Nạp JSON</button><button id="camera-export">Xuất cấu hình</button>
            <button id="camera-remove" hidden>Xóa bộ tự nạp</button>
          </div>
          <input id="camera-file" type="file" accept=".json,application/json" hidden>
          <label for="camera-sequence">Sequence của ảnh</label>
          <select id="camera-sequence"><option value="auto">Tự nhận diện theo frame</option></select>
          <label for="camera-source-system">Hệ trục của box 3D (48 trường hợp)</label>
          <select id="camera-source-system"></select>
          <label for="camera-target-system">Hệ trục đầu vào của calibration (48 trường hợp)</label>
          <select id="camera-target-system"></select>
          <p class="note">Cùng một góc nhìn tham chiếu cố định: ← trái, → phải, ↑ trên, ↓ dưới, ⊙ ra màn hình, ⊗ vào màn hình. Khi nhìn từ trên xuống: trên = tiến, dưới = lùi, ra màn hình = lên cao. Không lấy hướng theo camera 3D đang xoay.</p>
          <div class="axis-previews">
            <figure><svg id="camera-source-preview" viewBox="0 0 150 100" role="img" aria-label="Hệ trục của box"></svg><figcaption>Box 3D</figcaption></figure>
            <figure><svg id="camera-target-preview" viewBox="0 0 150 100" role="img" aria-label="Hệ trục của calibration"></svg><figcaption>Calibration</figcaption></figure>
          </div>
          <div class="config-actions"><button id="camera-apply-systems">Áp dụng hai hệ trục</button></div>
          <p id="camera-axis-summary" class="note" role="status"></p>
          <details id="camera-coordinate-details">
            <summary>Nâng cao: phép đổi trục, đơn vị và gốc tọa độ</summary>
            <label for="camera-axis-preset">Phép đổi nhanh box → calibration</label>
            <select id="camera-axis-preset"></select>
            <p class="note">Chọn nguồn cho từng trục đích của calibration. Áp dụng sau khi chọn đủ ba trục.</p>
            <div class="triple">
              <label>X lấy từ<select id="camera-axis-x"></select></label>
              <label>Y lấy từ<select id="camera-axis-y"></select></label>
              <label>Z lấy từ<select id="camera-axis-z"></select></label>
            </div>
            <label for="camera-scale">Hệ số đơn vị (mm → m: 0.001; cm → m: 0.01)</label>
            <input id="camera-scale" type="number" min="0" step="any" value="1">
            <p class="note">Độ dời gốc, theo đơn vị và hệ trục calibration:</p>
            <div class="triple">
              <label>ΔX<input id="camera-offset-x" type="number" step="any" value="0"></label>
              <label>ΔY<input id="camera-offset-y" type="number" step="any" value="0"></label>
              <label>ΔZ<input id="camera-offset-z" type="number" step="any" value="0"></label>
            </div>
            <div class="config-actions"><button id="camera-apply-coordinates">Áp dụng hệ trục</button></div>
          </details>
          <div class="config-actions"><button id="camera-config-reset">Trở về tự động theo task</button></div>
          <p id="camera-config-note" class="note">Lựa chọn lưu riêng cho task này, trong trình duyệt.</p>
          <p class="note">Dự án mới cần đúng calibration camera. Nạp JSON chứa K, T (3D → camera), size và D; hỗ trợ pinhole/Brown, tên camera bất kỳ. Đổi trục không thay thế calibration.</p>
          <p id="camera-config-error" role="alert" hidden></p>
          <label for="camera-mode">Kiểu hiển thị</label>
          <select id="camera-mode"><option value="wireframe">Khung cuboid 3D + tâm</option><option value="center">Chỉ tâm box</option></select>
          <label for="camera-scope">Box cần xem</label>
          <select id="camera-scope"><option value="all">Tất cả box đang hiển thị</option><option value="selected">Chỉ box đang chọn</option></select>
          <label><input id="camera-labels" type="checkbox">Hiện ID của box</label>
          <div class="legend"><span class="green">● Box đã gán</span><span class="cyan">⊕ Đang chọn</span></div>
          <p class="note">Chọn box trong 3D hoặc danh sách Objects để đối chiếu trên camera. Chỉ hiện trong vùng camera nhìn thấy; không xét vật che khuất.</p>
          <p class="note">Có dấu = có nhãn trong frame, chưa xác nhận đúng hoặc đã Save.</p>
          <footer><span id="camera-status" role="status">Đang tải công cụ camera…</span></footer>
        </div>
        <div id="edit-page" role="tabpanel" aria-labelledby="tab-edit" hidden>
          <strong>Mặt đất ước lượng</strong>
          <p class="note">Xem trước chỉ vẽ lưới. Đặt box hoặc bật tự bám đất sẽ sửa nhãn qua CVAT; dùng Undo và Save như bình thường. Kiểm tra mặt phẳng trước khi áp dụng.</p>
          <label for="floor-up">Trục hướng lên của dữ liệu box</label>
          <select id="floor-up"><option value="auto">Theo hệ trục box đã chọn</option><option value="+z">+Z hướng lên</option><option value="-z">−Z hướng lên</option><option value="+x">+X hướng lên</option><option value="-x">−X hướng lên</option><option value="+y">+Y hướng lên</option><option value="-y">−Y hướng lên</option></select>
          <label for="floor-unit">Đơn vị tọa độ box / point cloud</label>
          <select id="floor-unit"><option value="1">Mét</option><option value="0.01">Centimét</option><option value="0.001">Milimét</option></select>
          <div class="triple">
            <label>Bán kính (m)<input id="floor-radius" type="number" min="2" max="20" step="0.5" value="6"></label>
            <label>Dịch tối đa (m)<input id="floor-limit" type="number" min="0.05" max="10" step="0.05" value="2"></label>
          </div>
          <label><input id="floor-guide" type="checkbox" checked>Hiện lưới mặt đất ước lượng</label>
          <label><input id="floor-enabled" type="checkbox">Tự bám đất khi hoàn tất vẽ/sửa box</label>
          <div class="config-actions"><button id="floor-preview">Xem trước mặt đất</button><button id="floor-snap">Đặt box đang chọn sát đất</button></div>
          <p id="floor-status" class="note" role="status"></p>
          <hr>
          <strong>Đồng bộ góc quay Z của track</strong>
          <p class="note">Lấy góc Z ở frame đang chọn cho mọi keyframe hiển thị của cùng track. Đây là góc Euler Z của CVAT, chỉ là hướng quay trên mặt đất khi Z là trục đứng. Thao tác sẽ Save trước, ghi server rồi tải lại trang; có xác nhận và khôi phục lần gần nhất.</p>
          <div class="config-actions"><button id="yaw-sync">Đồng bộ góc Z</button><button id="yaw-undo">Khôi phục góc Z</button></div>
          <p id="yaw-status" class="note" role="status"></p>
        </div>
      </section>
      <button id="launcher" aria-expanded="false" aria-controls="panel" title="3D contrast và chiếu box lên ảnh camera">▦ 3D Tools</button>`;
    const $ = (id) => root.getElementById(id);
    let interval;
    let observer;
    let pending = false;
    let destroyed = false;
    let coordinateDraft = false;
    let systemDraft = false;
    let configTask = null;

    function systemPreview(id, system) {
        const canvas=$(id), api=window.CVATProjectionConfig;
        if(canvas.dataset.system===(system || '')) return;
        canvas.dataset.system=system || '';canvas.replaceChildren();
        const add=(tag,attrs,text)=>{
            const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
            for(const [key,value] of Object.entries(attrs))node.setAttribute(key,value);
            if(text)node.textContent=text;canvas.append(node);
        };
        if(!system || !api.systems[system]) {add('text',{x:75,y:50,fill:'#a8b8cc','font-size':11,'text-anchor':'middle'},'Chọn hệ trục');return;}
        const vectors={right:[44,0],left:[-44,0],up:[0,-32],down:[0,32],out:[-29,23],in:[29,-23]};
        api.systems[system].directions.forEach((key,i)=>{
            const [dx,dy]=vectors[key],x=75+dx,y=49+dy,color=['#ff8888','#86e7a7','#8ecbff'][i];
            add('line',{x1:75,y1:49,x2:x,y2:y,stroke:color,'stroke-width':2});
            const angle=Math.atan2(dy,dx),size=6;
            add('path',{d:`M${x-size*Math.cos(angle-0.5)},${y-size*Math.sin(angle-0.5)} L${x},${y} L${x-size*Math.cos(angle+0.5)},${y-size*Math.sin(angle+0.5)}`,fill:'none',stroke:color,'stroke-width':2});
            add('text',{x:x+(dx?Math.sign(dx)*9:0),y:y+(dy?Math.sign(dy)*10:4),fill:color,'font-size':12,'text-anchor':'middle'},`${'XYZ'[i]}${i===2&&['out','in'].includes(key)?api.directions[key].arrow:''}`);
        });
    }
    function syncSystemPreview() {
        systemPreview('camera-source-preview',$('camera-source-system').value);
        systemPreview('camera-target-preview',$('camera-target-system').value);
    }

    function options(id, values) {
        const select=$(id),signature=JSON.stringify(values);
        if(select.dataset.options===signature) return;
        select.replaceChildren(...values.map(([value,label])=>{
            const option=document.createElement('option');option.value=value;option.textContent=label;return option;
        }));
        select.dataset.options=signature;
    }
    function configAction(action) {
        try { action();$('camera-config-error').hidden=true;syncCameraControls(); }
        catch(error) {$('camera-config-error').textContent=error.message;$('camera-config-error').hidden=false;}
    }

    function syncControls() {
        for (const key of ['mode', 'size', 'gain', 'pointColor', 'background']) $(key).value = settings[key];
        $('enabled').checked = settings.enabled;
        $('size-value').textContent = `${settings.size.toFixed(1)} px`;
        $('gain-value').textContent = `${settings.gain.toFixed(1)}×`;
        $('gain').disabled = !settings.enabled || settings.mode !== 'intensity';
        $('pointColor').disabled = !settings.enabled || settings.mode !== 'bright';
        for (const key of ['mode', 'size', 'background']) $(key).disabled = !settings.enabled;
    }
    function restoreMaterial(material, original) {
        material.color.copy(original.color);
        const recompile = material.vertexColors !== original.vertexColors || material.sizeAttenuation !== original.sizeAttenuation;
        material.vertexColors = original.vertexColors;
        material.size = original.size;
        material.sizeAttenuation = original.sizeAttenuation;
        if (recompile) material.needsUpdate = true;
    }
    function reconcile() {
        if (destroyed) return;
        const scenes = new Set();
        document.querySelectorAll('canvas').forEach((canvas) => {
            if (canvas.scene?.isScene && typeof canvas.scene.traverse === 'function') scenes.add(canvas.scene);
        });
        const activeMaterials = new Set();
        for (const scene of scenes) {
            // CVAT 2.83.0 assigns a THREE.Color as the scene background.
            if (settings.enabled && scene.background?.isColor) {
                if (!backgrounds.has(scene)) backgrounds.set(scene, { original: scene.background, adjusted: scene.background.clone() });
                const record = backgrounds.get(scene);
                record.adjusted.set(settings.background);
                scene.background = record.adjusted;
            }
            if (settings.enabled) scene.traverse((object) => {
                if (!object.isPoints) return;
                const list = Array.isArray(object.material) ? object.material : [object.material];
                for (const material of list) {
                    if (!material?.isPointsMaterial || !material.color) continue;
                    activeMaterials.add(material);
                    if (!materials.has(material)) materials.set(material, {
                        color: material.color.clone(), vertexColors: material.vertexColors,
                        size: material.size, sizeAttenuation: material.sizeAttenuation,
                    });
                    const original = materials.get(material);
                    const vertexColors = settings.mode === 'intensity' && original.vertexColors;
                    const recompile = material.vertexColors !== vertexColors || material.sizeAttenuation !== false;
                    material.vertexColors = vertexColors;
                    material.size = settings.size;
                    material.sizeAttenuation = false;
                    if (settings.mode === 'bright') material.color.set(settings.pointColor);
                    else material.color.copy(original.color).multiplyScalar(settings.gain);
                    if (recompile) material.needsUpdate = true;
                }
            });
        }
        // Drop old frames and restore detached views, including shared side-view materials.
        for (const [material, original] of materials) {
            if (!activeMaterials.has(material)) { restoreMaterial(material, original); materials.delete(material); }
        }
        for (const [scene, record] of backgrounds) {
            if (!settings.enabled || !scenes.has(scene)) { scene.background = record.original; backgrounds.delete(scene); }
        }
        host.hidden = scenes.size === 0;
        $('status').textContent = `${scenes.size} view${scenes.size === 1 ? '' : 's'} · ${settings.enabled ? 'enhanced' : 'original'}`;
        syncCameraControls();
    }
    function syncCameraControls() {
        syncEditControls();
        const camera = window.CVATCameraIndicator?.getState();
        for (const id of ['camera-enabled', 'camera-mode', 'camera-scope', 'camera-labels']) $(id).disabled = !camera;
        if (!camera) return;
        const config=window.CVATCameraIndicator.getConfiguration();
        if(configTask!==config.task){configTask=config.task;coordinateDraft=false;systemDraft=false;}
        options('camera-profile',config.profiles.map(p=>[p.id,p.name]));
        $('camera-profile').value=config.profile;
        options('camera-sequence',[['auto',config.singleSequence?'Một bộ camera cho toàn bộ frame':'Tự nhận diện theo frame'],...config.sequences.map(key=>[key,key])]);
        $('camera-sequence').value=config.sequence;
        $('camera-sequence').disabled=config.singleSequence;
        const systems=[['','Chọn theo hướng các trục trong dữ liệu'],...Object.entries(config.systems).map(([id,s])=>[id,`${s.name} (${s.handedness})`])];
        options('camera-source-system',systems);options('camera-target-system',systems);
        if(!systemDraft) {
            $('camera-source-system').value=config.sourceSystem || '';
            $('camera-target-system').value=config.targetSystem || '';
        }
        syncSystemPreview();
        $('camera-axis-summary').textContent=`Đang áp dụng: ${config.axes.map((axis,i)=>`${'XYZ'[i]} = ${axis.toUpperCase()} box`).join('; ')} · hệ số ${config.scale}.`;
        $('camera-apply-systems').disabled=!$('camera-source-system').value || !$('camera-target-system').value;
        options('camera-axis-preset',[...Object.entries(config.presets).map(([id,p])=>[id,p.name]),['custom','Tùy chỉnh trục / dấu']]);
        for(const axis of ['x','y','z']) options(`camera-axis-${axis}`,['+x','-x','+y','-y','+z','-z'].map(value=>[value,value]));
        if(!coordinateDraft) {
            $('camera-axis-preset').value=Object.keys(config.presets).find(id=>JSON.stringify(config.presets[id].axes)===JSON.stringify(config.axes)) || 'custom';
            for(const [i,axis] of ['x','y','z'].entries()) {
                $(`camera-axis-${axis}`).value=config.axes[i];
                $(`camera-offset-${axis}`).value=config.offset[i];
            }
            $('camera-scale').value=config.scale;
        }
        $('camera-remove').hidden=!config.profile.startsWith('custom:');
        $('camera-config-note').textContent=`Lưu riêng ${config.task?`cho task ${config.task}`:'cho trang này'} trong trình duyệt. Bộ đang dùng: ${config.name}.`;
        $('camera-enabled').checked = camera.enabled;
        $('camera-mode').value = camera.mode;
        $('camera-scope').value = camera.scope;
        $('camera-labels').checked = camera.labels;
        for (const id of ['camera-mode', 'camera-scope', 'camera-labels']) $(id).disabled = !camera.enabled;
        $('camera-status').textContent = camera.error || (!camera.enabled ? 'Đã tắt chiếu box' :
            `${camera.count} dấu chiếu · ${camera.message}`);
    }
    function chooseTool(tool) {
        for (const name of ['contrast', 'camera', 'edit']) {
            $(`${name}-page`).hidden = name !== tool;
            $(`tab-${name}`).setAttribute('aria-selected', String(name === tool));
            $(`tab-${name}`).tabIndex = name === tool ? 0 : -1;
        }
        syncCameraControls();
    }
    function syncEditControls() {
        const floor=window.CVATAutoFloor?.getState(),yaw=window.CVATYawSync?.getState();
        for(const id of ['floor-up','floor-unit','floor-radius','floor-limit','floor-guide','floor-enabled','floor-preview','floor-snap'])$(id).disabled=!floor || !!yaw?.busy;
        if(floor) {
            $('floor-enabled').checked=floor.enabled;$('floor-guide').checked=floor.showGuide;
            $('floor-up').value=floor.upAxis;$('floor-unit').value=String(floor.metersPerUnit);
            if(root.activeElement!==$('floor-radius'))$('floor-radius').value=floor.radius;
            if(root.activeElement!==$('floor-limit'))$('floor-limit').value=floor.maxCorrection;
        }
        $('floor-status').textContent=floor?`${floor.message}${floor.resolvedUpAxis?` · Hướng lên: ${floor.resolvedUpAxis}`:''}`:'Cập nhật bản cài để dùng công cụ mặt đất.';
        $('yaw-sync').disabled=!yaw || yaw.busy;
        $('yaw-undo').disabled=!yaw || yaw.busy || !yaw.canUndo;
        $('yaw-status').textContent=yaw?`${yaw.selection} ${yaw.message}`:'Cập nhật bản cài để dùng đồng bộ góc Z.';
    }
    for(const [id,key,kind] of [['floor-up','upAxis','text'],['floor-unit','metersPerUnit','number'],['floor-radius','radius','number'],['floor-limit','maxCorrection','number'],['floor-guide','showGuide','check'],['floor-enabled','enabled','check']]) {
        $(id).addEventListener('change',()=>{
            try{window.CVATAutoFloor?.configure({[key]:kind==='check'?$(id).checked:kind==='number'?Number($(id).value):$(id).value});syncEditControls();}
            catch(error){$('floor-status').textContent=error.message;}
        });
    }
    $('floor-preview').addEventListener('click',()=>{window.CVATAutoFloor?.previewSelected();syncEditControls();});
    $('floor-snap').addEventListener('click',()=>{window.CVATAutoFloor?.snapSelected();syncEditControls();});
    for(const [id,action] of [['yaw-sync','syncSelected'],['yaw-undo','undoLast']])$(id).addEventListener('click',async()=>{
        const promise=window.CVATYawSync?.[action]();syncEditControls();await promise;syncEditControls();
    });
    for (const tool of ['contrast', 'camera', 'edit']) {
        $(`tab-${tool}`).addEventListener('click', () => chooseTool(tool));
        $(`tab-${tool}`).addEventListener('keydown', (event) => {
            if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
                event.preventDefault();
                const tabs=['contrast','camera','edit'],index=tabs.indexOf(tool);
                const next = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[2] : tabs[(index+(event.key==='ArrowRight'?1:2))%3];
                chooseTool(next); $(`tab-${next}`).focus();
            }
        });
    }
    for (const [id, key, checkbox] of [['camera-enabled', 'enabled', true], ['camera-mode', 'mode', false], ['camera-scope', 'scope', false], ['camera-labels', 'labels', true]]) {
        $(id).addEventListener('change', () => {
            window.CVATCameraIndicator?.setSettings({ [key]: checkbox ? $(id).checked : $(id).value });
            syncCameraControls();
        });
    }
    $('camera-profile').addEventListener('change',()=>configAction(()=>{
        coordinateDraft=false;systemDraft=false;window.CVATCameraIndicator.configure({profile:$('camera-profile').value});
    }));
    $('camera-sequence').addEventListener('change',()=>configAction(()=>window.CVATCameraIndicator.configure({sequence:$('camera-sequence').value})));
    $('camera-axis-preset').addEventListener('change',()=>{
        const preset=$('camera-axis-preset').value;
        if(preset==='custom') {coordinateDraft=true;$('camera-coordinate-details').open=true;return;}
        configAction(()=>{window.CVATCameraIndicator.configure({axes:window.CVATCameraIndicator.getConfiguration().presets[preset].axes});coordinateDraft=false;systemDraft=false;});
    });
    for(const id of ['camera-source-system','camera-target-system']) $(id).addEventListener('change',()=>{
        systemDraft=true;syncCameraControls();
    });
    $('camera-apply-systems').addEventListener('click',()=>configAction(()=>{
        window.CVATCameraIndicator.configureSystems($('camera-source-system').value,$('camera-target-system').value);
        systemDraft=false;coordinateDraft=false;
    }));
    for(const id of ['camera-scale',...['x','y','z'].flatMap(axis=>[`camera-axis-${axis}`,`camera-offset-${axis}`])]) {
        $(id).addEventListener('input',()=>{coordinateDraft=true;});
        $(id).addEventListener('change',()=>{coordinateDraft=true;});
    }
    $('camera-apply-coordinates').addEventListener('click',()=>configAction(()=>{
        window.CVATCameraIndicator.configure({axes:['x','y','z'].map(axis=>$(`camera-axis-${axis}`).value),
            scale:Number($('camera-scale').value),offset:['x','y','z'].map(axis=>Number($(`camera-offset-${axis}`).value))});
        coordinateDraft=false;systemDraft=false;
    }));
    $('camera-config-reset').addEventListener('click',()=>configAction(()=>{window.CVATCameraIndicator.resetConfiguration();coordinateDraft=false;systemDraft=false;}));
    $('camera-import').addEventListener('click',()=>$('camera-file').click());
    $('camera-file').addEventListener('change',async()=>{
        const file=$('camera-file').files?.[0],task=window.CVATCameraIndicator?.getConfiguration().task;
        if(!file)return;
        try {
            if(file.size>2*1024*1024)throw Error('File calibration tối đa 2 MB.');
            const content=await file.text();
            configAction(()=>{
                if(window.CVATCameraIndicator.getConfiguration().task!==task)throw Error('Task đã thay đổi; chọn lại file để nạp đúng task.');
                window.CVATCameraIndicator.importCalibration(content);coordinateDraft=false;systemDraft=false;
            });
        } catch(error){$('camera-config-error').textContent=error.message;$('camera-config-error').hidden=false;}
        finally{$('camera-file').value='';}
    });
    $('camera-export').addEventListener('click',()=>configAction(()=>{
        const api=window.CVATCameraIndicator;
        const url=URL.createObjectURL(new Blob([JSON.stringify(api.exportCalibration(),null,2)],{type:'application/json'}));
        const link=document.createElement('a');link.href=url;link.download=`cvat-calibration-task-${api.getConfiguration().task || 'local'}.json`;
        document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
    }));
    $('camera-remove').addEventListener('click',()=>configAction(()=>{window.CVATCameraIndicator.removeCalibration();coordinateDraft=false;systemDraft=false;}));
    function schedule() {
        if (pending || destroyed) return;
        pending = true;
        requestAnimationFrame(() => { pending = false; reconcile(); });
    }
    function update(patch) {
        settings = normalize({ ...settings, ...patch });
        try { localStorage.setItem(STORAGE_KEY, JSON.stringify(settings)); } catch (_) { /* private browsing */ }
        syncControls();
        reconcile();
    }
    function showPanel(open) {
        $('panel').hidden = !open;
        $('launcher').setAttribute('aria-expanded', String(open));
    }
    $('launcher').addEventListener('click', () => showPanel($('panel').hidden));
    $('close').addEventListener('click', () => { showPanel(false); $('launcher').focus(); });
    $('enabled').addEventListener('change', () => update({ enabled: $('enabled').checked }));
    for (const key of ['mode', 'pointColor', 'background']) $(key).addEventListener('input', () => update({ [key]: $(key).value }));
    for (const key of ['size', 'gain']) $(key).addEventListener('input', () => update({ [key]: Number($(key).value) }));
    $('reset').addEventListener('click', () => update(DEFAULTS));
    root.addEventListener('keydown', (event) => { if (event.key === 'Escape') { showPanel(false); $('launcher').focus(); } });
    // Avoid forwarding interactions with the tool to CVAT's annotation shortcuts.
    for (const event of ['keydown', 'keyup', 'pointerdown', 'mousedown', 'wheel']) root.addEventListener(event, (e) => e.stopPropagation());

    function mount() {
        if (destroyed) return;
        document.body.appendChild(host);
        syncControls();
        document.addEventListener('canvas.setup', schedule, true);
        observer = new MutationObserver(schedule);
        observer.observe(document.body, { childList: true, subtree: true });
        interval = setInterval(reconcile, 500);
        reconcile();
    }
    window.CVATPointContrast = Object.freeze({
        version: VERSION,
        getSettings: () => ({ ...settings }),
        setSettings: update,
        refresh: reconcile,
        destroy() {
            settings.enabled = false;
            reconcile();
            destroyed = true;
            clearInterval(interval);
            observer?.disconnect();
            document.removeEventListener('canvas.setup', schedule, true);
            document.removeEventListener('DOMContentLoaded', mount);
            host.remove();
            delete window.CVATPointContrast;
        },
    });
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
    else mount();
})();
