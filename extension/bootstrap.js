/* Runs in the page's MAIN world to read CVAT's canvas.scene/getDrawnObjects. */
(() => {
    window.CVATCameraIndicator?.destroy();
    window.CVATPointContrast?.destroy();
    window.CVATViewerToolsExtension = true;
})();
