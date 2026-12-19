const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const api = require('../projection-config.js');
const camera = {K:[[100,0,100],[0,100,50],[0,0,1]],T:[[1,0,0,0],[0,1,0,0],[0,0,1,0]],size:[200,100],D:[0,0,0,0,0]};

test('all 48 signed axis permutations preserve length and can be reversed', () => {
    const point=[2,-3,7];
    for(const axes of [['x','y','z'],['x','z','y'],['y','x','z'],['y','z','x'],['z','x','y'],['z','y','x']]) {
        for(let signs=0;signs<8;signs++) {
            const signed=axes.map((axis,i)=>`${signs&(1<<i)?'-':'+'}${axis}`);
            const config=api.configuration({axes:signed});
            const result=api.transformPoint(point,config);
            assert.equal(result.reduce((sum,v)=>sum+v*v,0),62);
            const reverse=['x','y','z'].map(axis=>{
                const i=axes.indexOf(axis);return `${signed[i][0]}${'xyz'[i]}`;
            });
            assert.deepEqual(api.transformPoint(result,api.configuration({axes:reverse})),point);
        }
    }
});
test('units and origin are applied after axis conversion',()=>{
    const config=api.configuration({axes:['+z','-x','-y'],scale:0.001,offset:[1,2,3]});
    assert.deepEqual(api.transformPoint([1000,2000,3000],config),[4,1,1]);
    assert.throws(()=>api.configuration({axes:['+x','-x','+z']}));
    assert.throws(()=>api.configuration({scale:0}));
    assert.throws(()=>api.configuration({scale:-1}));
    assert.throws(()=>api.configuration({offset:[0,NaN,0]}));
});
test('raw camera-to-lidar extrinsics invert translation and rotation',()=>{
    const profile=api.profile({meta_info:{image_size:[200,100]},calib:{front:{
        cam_intrinsic:camera.K,cam_to_velo:[[0,0,1,1],[-1,0,0,2],[0,-1,0,3],[0,0,0,1]]
    }}});
    assert.deepEqual(profile.cameras.front.T,[[0,-1,0,2],[0,0,-1,3],[1,0,0,-1]]);
    assert.deepEqual(profile.cameras.front.D,[0,0,0,0,0]);
});
test('grouped raw calibrations do not require five sequences or seven cameras',()=>{
    const result=api.profile({s07:{meta_info:{image_size:[200,100]},calib:{front:{cam_intrinsic:camera.K,cam_to_velo:[[1,0,0,0],[0,1,0,0],[0,0,1,0],[0,0,0,1]]}}}});
    assert.deepEqual(Object.keys(result.sequences),['07']);
    assert.deepEqual(Object.keys(result.sequences['07']),['front']);
});
test('camera matching accepts path, case and aliases but rejects ambiguous names',()=>{
    const profile=api.profile({cameras:{front:{...camera,aliases:['image_02']},left:camera}});
    assert.equal(api.cameraFor('related_images/IMAGE_02.JPG',profile.cameras).name,'front');
    assert.equal(api.cameraFor('left/frame_0001.jpg',profile.cameras).name,'left');
    assert.equal(api.cameraFor('other.jpg',profile.cameras),null);
    profile.cameras.left.aliases=['image_02'];
    assert.equal(api.cameraFor('image_02.jpg',profile.cameras),null);
});
test('sequences require explicit frame mapping or manual choice for unknown filenames',()=>{
    const profile=api.profile({sequences:{alpha:{front:camera},beta:{front:camera}},frameSequences:{'0001.pcd':'alpha'}});
    assert.equal(api.sequenceFor(profile,'drive/0001.pcd').key,'alpha');
    assert.equal(api.sequenceFor(profile,'0002.pcd').cameras,null);
    assert.equal(api.sequenceFor(profile,'0002.pcd','beta').key,'beta');
    assert.equal(api.sequenceFor(profile,'0001.pcd','absent').cameras,null);
    assert.throws(()=>api.profile({sequences:{alpha:{front:camera}},frameSequences:{'0001.pcd':'absent'}}));
});
test('lens fold bound is derived from Brown coefficients; pinhole ignores distortion',()=>{
    const brown=api.profile({cameras:{front:{...camera,D:[-1,0,0,0,0]}}}).cameras.front;
    assert.ok(Math.abs(brown.r2max-1/3)<1e-10);
    const pinhole=api.profile({cameras:{front:{...camera,model:'pinhole',D:[-1,0,0,0,0]}}}).cameras.front;
    assert.equal(pinhole.r2max,null);
    assert.deepEqual(pinhole.D,[0,0,0,0,0]);
});
test('malformed matrices, image sizes and unsupported lens models are rejected',()=>{
    const reject=value=>assert.throws(()=>api.profile({cameras:{front:value}}));
    reject({...camera,T:[[0,0,0,0],[0,0,0,0],[0,0,0,0]]});
    reject({...camera,T:[...camera.T,[0,0,1,1]]});
    reject({...camera,K:[[NaN,0,1],[0,1,1],[0,0,1]]});
    reject({...camera,size:[0,100]});
    reject({...camera,model:'fisheye'});
    reject({...camera,D:Array(8).fill(0)});
    assert.throws(()=>api.profile({schema:99,cameras:{front:camera}}));
});
test('template imports without mutating caller data',()=>{
    const template=JSON.parse(fs.readFileSync(path.join(__dirname,'../calibration-template.json'),'utf8'));
    const original=JSON.stringify(template);
    const normalized=api.profile(template);
    normalized.cameras.front.K[0][0]=123;
    assert.equal(JSON.stringify(template),original);
});

test('48 named systems include requested views and both handednesses',()=>{
    assert.equal(Object.keys(api.systems).length,48);
    assert.equal(Object.values(api.systems).filter(s=>s.handedness==='tay phải').length,24);
    for(const id of ['left-down-out','right-up-out','down-right-out','down-right-in']) assert.ok(api.systems[id]);
    assert.deepEqual(api.axesBetween('down-right-out','left-down-out'),['-y','+x','+z']);
    assert.deepEqual(api.axesBetween('up-left-out','left-down-out'),api.presets.fluToVf.axes);
    assert.deepEqual(api.axesBetween('right-in-up','up-left-out'),api.presets.opticalToFlu.axes);
    assert.throws(()=>api.axesBetween('left-right-up','right-up-out'));
});

test('all 2304 source/target pairs preserve independently specified physical coordinates',()=>{
    const physical={right:[1,0,0],left:[-1,0,0],up:[0,1,0],down:[0,-1,0],out:[0,0,1],in:[0,0,-1]};
    const world=[2,-3,7];
    const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
    for(const source of Object.keys(api.systems)) for(const target of Object.keys(api.systems)) {
        const from=source.split('-').map(key=>dot(world,physical[key]));
        const expected=target.split('-').map(key=>dot(world,physical[key]));
        const config=api.configuration({axes:api.axesBetween(source,target),sourceSystem:source,targetSystem:target});
        assert.deepEqual(api.transformPoint(from,config),expected,`${source} → ${target}`);
    }
});

test('frame metadata round-trips and cannot disagree with actual transform',()=>{
    const value={axes:['-y','+x','+z'],sourceSystem:'down-right-out',targetSystem:'left-down-out'};
    const config=api.configuration(value);
    assert.deepEqual(api.configuration(JSON.parse(JSON.stringify(config))),config);
    assert.throws(()=>api.configuration({...value,axes:['+x','+y','+z']}));
    assert.throws(()=>api.configuration({sourceSystem:'down-right-out'}));
    assert.equal(api.profile({...camera,cameras:{front:camera},coordinateSystem:'down-right-out'}).coordinateSystem,'down-right-out');
    assert.throws(()=>api.profile({cameras:{front:camera},coordinateSystem:'invalid'}));
});
