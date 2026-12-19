// Run with Node and an installed Playwright (or set CVAT_TEST_PLAYWRIGHT_MODULE).
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require(process.env.CVAT_TEST_PLAYWRIGHT_MODULE || 'playwright');
const root = path.resolve(__dirname, '..');
const server = http.createServer((request, response) => {
    const files = {
        '/tests/viewer-tools.html': ['tests/viewer-tools.html', 'text/html'],
        '/contrast.js': ['contrast.js', 'application/javascript'],
        '/camera-indicator.js': ['camera-indicator.js', 'application/javascript'],
        '/projection-config.js': ['projection-config.js', 'application/javascript'],
    };
    const file = files[new URL(request.url, 'http://localhost').pathname];
    if (!file) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': file[1] });
    response.end(fs.readFileSync(path.join(root, file[0])));
});
(async () => {
    let browser;
    try {
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        browser = await chromium.launch({ headless: true,
            ...(process.env.CVAT_TEST_BROWSER ? { executablePath: process.env.CVAT_TEST_BROWSER } : {}) });
        const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
        page.on('pageerror',error=>console.error('Browser error:',error.message));
        await page.goto(`http://127.0.0.1:${server.address().port}/tests/viewer-tools.html`);
        await page.waitForFunction(() => /PASS|FAIL/.test(document.title));
        console.log(await page.locator('#result').innerText());
        if (!(await page.title()).startsWith('PASS')) process.exitCode = 1;
    } catch (error) { console.error(error); process.exitCode = 1; }
    finally { if (browser) await browser.close(); server.close(); }
})();
