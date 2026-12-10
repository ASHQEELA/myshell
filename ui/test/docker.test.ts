import { describe, expect, it } from 'vitest';
import { DockerApp, dockerProblem, parseContainers, parseImages, type DockerExec } from '../src/apps/docker.js';
import { parseAppLine } from '../src/controller.js';
import type { AppHost } from '../src/apps/base.js';
import { PALETTES } from '../src/theme.js';

const P = PALETTES.default!;
const k = (input = '', more: Record<string, unknown> = {}) => ({ input, ...more }) as never;
const text = (a: DockerApp, w = 100, h = 16) => a.rows(P, w, h).map((r) => r.map((g) => g.t).join('')).join('\n');
const tick = () => new Promise((r) => setTimeout(r, 20));
const said: string[] = [];
const host = { cwd: () => '/', say: (m: string) => said.push(m), changed() {}, engine: {} } as unknown as AppHost;

const ps = [
  { ID: 'a1', Names: 'web', Image: 'nginx:1', Status: 'Up 2 hours', State: 'running', Ports: '0.0.0.0:80->80/tcp' },
  { ID: 'b2', Names: 'db', Image: 'postgres:16', Status: 'Exited (0) 3 days ago', State: 'exited', Ports: '' },
].map((o) => JSON.stringify(o)).join('\n');
const imgs = [{ ID: 'i1', Repository: 'nginx', Tag: '1', Size: '187MB', CreatedSince: '2 weeks ago' }, { ID: 'i2', Repository: '<none>', Tag: '<none>', Size: '5MB', CreatedSince: '1 day ago' }].map((o) => JSON.stringify(o)).join('\n');

function fake(calls: string[][], fail = '') {
  const exec: DockerExec = async (args) => {
    calls.push(args);
    if (fail) return { code: 1, out: '', err: fail };
    if (args[0] === 'ps') return { code: 0, out: ps, err: '' };
    if (args[0] === 'images') return { code: 0, out: imgs, err: '' };
    if (args[0] === 'logs') return { code: 0, out: 'boot ok\nERROR bad thing\n', err: '' };
    return { code: 0, out: '', err: '' };
  };
  return exec;
}

describe('docker panel', () => {
  it('parses containers, images and problems', () => {
    expect(parseContainers(ps)[0]).toMatchObject({ id: 'a1', name: 'web', state: 'running' });
    expect(parseContainers('garbage\n{bad')).toEqual([]);
    expect(parseImages(imgs).map((i) => i.name)).toEqual(['nginx:1', '<none>:<none>'.replace(':<none>', '')]);
    expect(dockerProblem('Cannot connect to the Docker daemon at unix:///x')).toContain('not running');
    expect(dockerProblem('permission denied while trying')).toContain('No permission');
    expect(dockerProblem('Docker is not installed or not on your PATH.')).toContain('not installed');
  });

  it('lists containers and acts on the selected one', async () => {
    const calls: string[][] = [];
    const app = new DockerApp(host, fake(calls), 0);
    await tick();
    const t = text(app);
    expect(t).toContain('web'); expect(t).toContain('postgres:16'); expect(t).toContain('Up 2 hours');
    app.key(k('', { downArrow: true }));
    app.key(k('s')); await tick();
    expect(calls.some((c) => c.join(' ') === 'start b2')).toBe(true);
    app.key(k('x')); await tick();
    app.key(k('t')); await tick();
    expect(calls.some((c) => c.join(' ') === 'stop b2')).toBe(true);
    expect(calls.some((c) => c.join(' ') === 'restart b2')).toBe(true);
    app.key(k('d')); expect(text(app)).toContain('Remove container db');
    app.key(k('n')); expect(calls.some((c) => c[0] === 'rm')).toBe(false);
    app.key(k('d')); app.key(k('y')); await tick();
    expect(calls.some((c) => c.join(' ') === 'rm -f b2')).toBe(true);
    app.dispose();
  });

  it('shows logs and leaves them with Escape', async () => {
    const calls: string[][] = [];
    const app = new DockerApp(host, fake(calls), 0);
    await tick();
    app.key(k('', { return: true })); await tick();
    expect(text(app)).toContain('Logs of web'); expect(text(app)).toContain('ERROR bad thing');
    app.key(k('', { upArrow: true })); expect(app.logs?.scroll).toBe(1);
    expect(app.key(k('', { escape: true }))).toBe(false);
    expect(app.logs).toBeNull();
    expect(app.key(k('', { escape: true }))).toBe(true);
    app.dispose();
  });

  it('switches to images and removes one after a question', async () => {
    const calls: string[][] = [];
    const app = new DockerApp(host, fake(calls), 0);
    await tick();
    app.key(k('', { tab: true }));
    expect(text(app)).toContain('187MB');
    app.key(k('d')); app.key(k('y')); await tick();
    expect(calls.some((c) => c.join(' ') === 'rmi i1')).toBe(true);
    app.dispose();
  });

  it('explains when docker is not running, and opens only without words', async () => {
    const app = new DockerApp(host, fake([], 'Cannot connect to the Docker daemon'), 0);
    await tick();
    expect(text(app)).toContain('Docker is not running');
    expect(app.rows(P, 80, 12).length).toBe(12);
    app.dispose();
    expect(parseAppLine('docker')).toEqual({ kind: 'docker', args: [] });
    expect(parseAppLine('docker ps')).toBeNull();
  });
});
