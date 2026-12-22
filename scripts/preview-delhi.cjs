const { spawn } = require('node:child_process');
const net = require('node:net');

// Use a free loopback port to avoid opening another local project.
const probe = net.createServer();
probe.listen(0, 'localhost', () => {
  const port = probe.address().port;
  const url = 'http://localhost:' + port + (process.argv.includes('--admin') ? '/admin' : '/pl');
  probe.close(() => {
    const server = spawn(process.execPath, [
      require.resolve('next/dist/bin/next'), 'dev', '-H', 'localhost', '-p', String(port)
    ], { stdio: 'inherit' });
    server.on('exit', code => process.exit(code ?? 0));
    console.log('Delhi Delicious preview', url);
    const timer = setInterval(async () => {
      try {
        const response = await fetch(new URL('/images/logo.png', url), { method: 'HEAD' });
        if (!response.ok) return;
        clearInterval(timer);
        spawn('rundll32.exe', ['url.dll,FileProtocolHandler', url], { windowsHide: true })
          .on('error', () => console.log('Open this address in your browser', url));
      } catch {
        // Wait for Next.js to listen.
      }
    }, 1000);
  });
});
