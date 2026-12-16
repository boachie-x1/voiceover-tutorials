// Serves the demo site on this computer only: node examples/demo/serve.mjs [port]
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export function serveDemo(port = 4173) {
  const html = readFileSync(new URL('./site/index.html', import.meta.url));
  const server = createServer((req, res) => {
    if (req.url !== '/' && req.url !== '/index.html') { res.writeHead(404).end('Not found'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }).end(html);
  });
  return new Promise((resolve) => server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` })));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await serveDemo(Number(process.argv[2]) || 4173);
  console.log(`Demo site: ${url}\nIn another terminal, set DEMO_URL=${url} and run: voiceover make examples/demo`);
}
