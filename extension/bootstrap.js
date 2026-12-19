/* Runs in the page's MAIN world to read CVAT's canvas.scene/getDrawnObjects. */
(() => {
    const owned=['CVATAutoFloor','CVATYawSync','CVATCameraIndicator','CVATPointContrast'];
    if(window.CVATViewerToolsExtension && owned.every(name=>window[name]?.version==='2.3.0'))return;
    if(window.CVATYawSync?.getState().busy)throw Error('Đợi đồng bộ góc Z hoàn tất trước khi thay công cụ.');
    window.CVATAutoFloor?.destroy();
    window.CVATYawSync?.destroy();
    window.CVATCameraIndicator?.destroy();
    window.CVATPointContrast?.destroy();
    window.CVATViewerToolsExtension = true;
})();
