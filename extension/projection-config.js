/* Local calibration import and coordinate transforms. No network or annotation writes. */
((root) => {
    'use strict';
    const identity = () => ({ profile: 'auto', sequence: 'auto', axes: ['+x','+y','+z'], scale: 1, offset: [0,0,0] });
    // Directions share ONE fixed reference view; never use the rotating 3D viewport.
    const directions = Object.freeze({
        right: {axis:0, sign:1, label:'phải', arrow:'→'}, left: {axis:0, sign:-1, label:'trái', arrow:'←'},
        up: {axis:1, sign:1, label:'trên', arrow:'↑'}, down: {axis:1, sign:-1, label:'dưới', arrow:'↓'},
        out: {axis:2, sign:1, label:'ra màn hình', arrow:'⊙'}, in: {axis:2, sign:-1, label:'vào màn hình', arrow:'⊗'},
    });
    const systems = Object.create(null);
    for (const x of Object.keys(directions)) for (const y of Object.keys(directions)) for (const z of Object.keys(directions)) {
        const keys=[x,y,z], d=keys.map(key=>directions[key]);
        if(new Set(d.map(v=>v.axis)).size!==3) continue;
        const inversions=d.reduce((sum,v,i)=>sum+d.slice(i+1).filter(w=>v.axis>w.axis).length,0);
        const handedness=(inversions%2?-1:1)*d.reduce((product,v)=>product*v.sign,1);
        systems[keys.join('-')]=Object.freeze({
            name:keys.map((key,i)=>`${'xyz'[i]}-${directions[key].label}`).join(' · '),
            directions:Object.freeze(keys), handedness:handedness===1?'tay phải':'tay trái',
        });
    }
    Object.freeze(systems);
    function axesBetween(source, target) {
        if(!Object.hasOwn(systems,source) || !Object.hasOwn(systems,target)) throw Error('Chọn đủ hệ trục box và hệ trục calibration.');
        const from=systems[source].directions.map(key=>directions[key]);
        return systems[target].directions.map(key=>{
            const to=directions[key], index=from.findIndex(v=>v.axis===to.axis);
            return `${from[index].sign===to.sign?'+':'-'}${'xyz'[index]}`;
        });
    }
    const presets = {
        identity: { name: 'Giữ nguyên — cùng hệ trục calibration', axes: ['+x','+y','+z'] },
        fluToVf: { name: 'x-trên/y-trái/z-ra → x-trái/y-dưới/z-ra', axes: ['+y','-x','+z'] },
        vfToFlu: { name: 'x-trái/y-dưới/z-ra → x-trên/y-trái/z-ra', axes: ['-y','+x','+z'] },
        opticalToFlu: { name: 'x-phải/y-vào/z-trên → x-trên/y-trái/z-ra', axes: ['+z','-x','-y'] },
        fluToOptical: { name: 'x-trên/y-trái/z-ra → x-phải/y-vào/z-trên', axes: ['-y','-z','+x'] },
    };
    function configuration(value = {}) {
        const result = { ...identity(), ...value };
        if (typeof result.profile !== 'string' || typeof result.sequence !== 'string') throw Error('Sai lựa chọn calibration/sequence.');
        if (!Array.isArray(result.axes) || result.axes.length!==3 ||
            !result.axes.every(v => /^[+-][xyz]$/.test(v)) || new Set(result.axes.map(v=>v[1])).size!==3) {
            throw Error('Ba trục phải dùng x, y, z khác nhau; có thể đổi dấu từng trục.');
        }
        if (!Number.isFinite(result.scale) || result.scale<=0) throw Error('Hệ số đơn vị phải lớn hơn 0.');
        if (!Array.isArray(result.offset) || result.offset.length!==3 || !result.offset.every(Number.isFinite)) throw Error('Gốc tọa độ cần ba số hữu hạn.');
        const frames={};
        if(result.sourceSystem!=null || result.targetSystem!=null) {
            const axes=axesBetween(result.sourceSystem,result.targetSystem);
            if(axes.some((axis,i)=>axis!==result.axes[i])) throw Error('Hệ trục đã chọn không khớp phép đổi trục.');
            frames.sourceSystem=result.sourceSystem;frames.targetSystem=result.targetSystem;
        }
        return { profile: result.profile, sequence: result.sequence, axes: [...result.axes], scale: result.scale, offset: [...result.offset], ...frames };
    }
    function transformPoint(point, config) {
        return config.axes.map((axis,i) => (axis[0]==='-'?-1:1)*point['xyz'.indexOf(axis[1])]*config.scale+config.offset[i]);
    }
    function matrix(value, rows, cols, name) {
        if (!Array.isArray(value) || value.length!==rows || !value.every(row=>Array.isArray(row)&&row.length===cols&&row.every(Number.isFinite))) throw Error(`${name}: cần ma trận ${rows}×${cols} với các số hữu hạn.`);
        return value.map(row=>[...row]);
    }
    function rigid(value, name) {
        if (value?.length===4) {
            matrix(value,4,4,name);
            if (value[3].some((v,i)=>Math.abs(v-(i===3?1:0))>1e-8)) throw Error(`${name}: hàng cuối phải là [0,0,0,1].`);
            value=value.slice(0,3);
        }
        const result=matrix(value,3,4,name);
        for(let i=0;i<3;i++) for(let j=0;j<3;j++) {
            const dot=result[i].slice(0,3).reduce((sum,v,k)=>sum+v*result[j][k],0);
            if(Math.abs(dot-(i===j?1:0))>1e-3) throw Error(`${name}: phần quay phải trực giao; đặt đổi đơn vị ở phần hệ trục.`);
        }
        return result;
    }
    function inverseRigid(value) {
        const m=rigid(value,'cam_to_velo');
        return [0,1,2].map(i=>[m[0][i],m[1][i],m[2][i],-m.reduce((s,row)=>s+row[i]*row[3],0)]);
    }
    function radiusLimit(d) {
        const [k1,k2,,,k3]=d, a=21*k3, b=10*k2, c=3*k1;
        const discriminant=b*b-4*a*c;
        const critical=a ? (discriminant<0?[]:[(-b-Math.sqrt(discriminant))/(2*a),(-b+Math.sqrt(discriminant))/(2*a)]) : (b?[-c/b]:[]);
        const slope=r=>1+3*k1*r+5*k2*r*r+7*k3*r*r*r;
        let low=0;
        for(let high of [...critical.filter(v=>v>0&&v<1e4),1e4].sort((x,y)=>x-y)) {
            if(slope(high)<=1e-12) {
                for(let i=0;i<100;i++){const middle=(low+high)/2;if(slope(middle)>1e-12)low=middle;else high=middle;}
                return low;
            }
            low=high;
        }
        return null;
    }
    function cameras(source, imageSize) {
        if (!source || typeof source!=='object' || Array.isArray(source) || !Object.keys(source).length || Object.keys(source).length>128) throw Error('Cần từ 1 đến 128 camera.');
        const result=Object.create(null);
        for(const [name,value] of Object.entries(source)) {
            if(!value || typeof value!=='object') throw Error(`Camera ${name}: sai cấu hình.`);
            if(value.model && !['brown','pinhole'].includes(value.model)) throw Error(`Camera ${name}: hiện hỗ trợ pinhole và Brown k1,k2,p1,p2,k3.`);
            const K=matrix(value.K || value.cam_intrinsic,3,3,`${name}.K`);
            if(K[0][0]<=0 || K[1][1]<=0 || K[2].some((v,i)=>Math.abs(v-(i===2?1:0))>1e-8)) throw Error(`Camera ${name}: K không hợp lệ.`);
            const T=value.T ? rigid(value.T,`${name}.T`) : inverseRigid(value.cam_to_velo);
            const size=value.size || imageSize;
            if(!Array.isArray(size)||size.length!==2||!size.every(v=>Number.isInteger(v)&&v>0)) throw Error(`Camera ${name}: cần size [rộng,cao] của ảnh dùng để hiệu chuẩn.`);
            let D=value.model==='pinhole' ? [0,0,0,0,0] : (value.D || value.distortion || [0,0,0,0,0]);
            if(!Array.isArray(D)||![4,5].includes(D.length)||!D.every(Number.isFinite)) throw Error(`Camera ${name}: cần 4 hoặc 5 hệ số Brown; fisheye/rational cần chuyển đổi riêng.`);
            D=[...D,...Array(5-D.length).fill(0)];
            const aliases=value.aliases || [];
            if(!Array.isArray(aliases)||!aliases.every(v=>typeof v==='string')) throw Error(`Camera ${name}: aliases phải là danh sách tên ảnh.`);
            result[name]={K,T,size:[...size],D,r2max:radiusLimit(D),aliases:[...aliases],model:value.model || 'brown'};
        }
        return result;
    }
    function profile(input) {
        if(!input || typeof input!=='object' || Array.isArray(input)) throw Error('Calibration phải là một đối tượng JSON.');
        if(input.schema && input.schema!==2) throw Error('Schema calibration không được hỗ trợ (cần schema 2).');
        const result={name:typeof input.name==='string'&&input.name.trim()?input.name.trim().slice(0,120):'Calibration đã nạp'};
        if(input.coordinateSystem!=null) {
            if(!Object.hasOwn(systems,input.coordinateSystem)) throw Error('coordinateSystem không hợp lệ.');
            result.coordinateSystem=input.coordinateSystem;
        }
        if(input.cameras || input.calib) result.cameras=cameras(input.cameras || input.calib,input.meta_info?.image_size);
        else {
            const source=input.sequences || Object.fromEntries(Object.entries(input).filter(([k])=>/^s\d{2}$/.test(k)).map(([k,v])=>[k.slice(1),v]));
            if(!source || !Object.keys(source).length || Object.keys(source).length>256) throw Error('Thiếu cameras hoặc sequences trong calibration.');
            result.sequences=Object.create(null);
            for(const [key,value] of Object.entries(source)) result.sequences[key]=cameras(value.calib || value.cameras || value,value.meta_info?.image_size);
        }
        result.frameSequences=Object.create(null);
        for(const [frame,key] of Object.entries(input.frameSequences || {})) {
            if(typeof key!=='string' || !Object.hasOwn(result.sequences || {},key)) throw Error(`frameSequences: sequence ${key} không tồn tại.`);
            result.frameSequences[frame]=key;
        }
        return result;
    }
    function sequenceFor(value, filename, choice='auto') {
        if(value?.cameras) return {key:'*',cameras:value.cameras};
        const sequences=value?.sequences || {};
        const basename=filename.split(/[\\/]/).pop();
        const key=choice!=='auto'?choice:value?.frameSequences?.[filename] || value?.frameSequences?.[basename] || filename.match(/s(\d{2})f\d+/i)?.[1];
        return {key:key || null,cameras:Object.hasOwn(sequences,key)?sequences[key]:null};
    }
    function cameraFor(title, source) {
        if(!source) return null;
        const tokens=new Set([title,...title.split(/[\\/]/)].flatMap(v=>[v.toLowerCase(),v.replace(/\.[^.]+$/,'').toLowerCase()]));
        const matches=Object.entries(source).filter(([name,value])=>[name,...(value.aliases || [])].some(v=>tokens.has(v.toLowerCase())));
        return matches.length===1?{name:matches[0][0],camera:matches[0][1]}:null;
    }
    const api=Object.freeze({identity,presets,systems,directions,axesBetween,configuration,transformPoint,profile,sequenceFor,cameraFor});
    if(typeof module!=='undefined' && module.exports) module.exports=api; else root.CVATProjectionConfig=api;
})(globalThis);
