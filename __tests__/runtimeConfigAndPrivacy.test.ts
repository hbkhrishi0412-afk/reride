import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(__dirname, '..');

describe('Runtime headers, boot HTML, and avatar privacy guards', () => {
  it('configures microphone=(self) and Razorpay Checkout origins in vercel.json', () => {
    const raw = fs.readFileSync(path.join(rootDir, 'vercel.json'), 'utf8');
    const config = JSON.parse(raw) as {
      headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
    };
    const appRule = config.headers.find((h) => h.source === '/((?!api/).*)');
    expect(appRule).toBeDefined();
    const headerMap = new Map(appRule!.headers.map((h) => [h.key, h.value]));

    const permissions = headerMap.get('Permissions-Policy') || '';
    expect(permissions).toContain('microphone=(self)');

    const csp = headerMap.get('Content-Security-Policy') || '';
    expect(csp).toContain('https://checkout.razorpay.com');
    expect(csp).toContain('https://*.razorpay.com');
  });

  it('removes dead /index.css preload and defines @keyframes shimmer inside #critical-css', () => {
    const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
    expect(html).not.toContain('href="/index.css"');

    const criticalStart = html.indexOf('<style id="critical-css">');
    const criticalEnd = html.indexOf('</style>', criticalStart);
    expect(criticalStart).toBeGreaterThan(-1);
    const criticalCss = html.slice(criticalStart, criticalEnd);
    expect(criticalCss).toContain('@keyframes shimmer');
  });

  it('does not leak user emails to i.pravatar.cc in runtime Header, boot script, or registration', () => {
    for (const relPath of [
      'components/Header.tsx',
      'public/reride-boot.js',
      'services/dataService.ts',
    ]) {
      const content = fs.readFileSync(path.join(rootDir, relPath), 'utf8');
      expect(content).not.toContain('i.pravatar.cc');
    }
  });
});
