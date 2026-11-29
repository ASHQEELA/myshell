import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { encode, parseLine, type Methods, type RunResult } from './protocol.js';

/** What the screen needs from the shell. A fake one stands in for it in tests. */
export interface EngineLike {
  call<M extends keyof Methods>(method: M, params: Methods[M][0]): Promise<Methods[M][1]>;
  run(line: string, onOutput: (text: string) => void, columns?: number): Promise<RunResult>;
  close(): void;
  onExit(cb: (code: number | null, stderr: string) => void): void;
}

interface Pending {
  resolve: (value: never) => void;
  reject: (reason: Error) => void;
  onOutput?: (text: string) => void;
}

/** Splits a stream of text into lines, keeping the unfinished tail for the next chunk. */
export class LineSplitter {
  private tail = '';
  push(chunk: string): string[] {
    const parts = (this.tail + chunk).split('\n');
    this.tail = parts.pop() ?? '';
    return parts.filter((p) => p.trim() !== '');
  }
}

export class Engine implements EngineLike {
  private child: ChildProcessWithoutNullStreams;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  private exitCb: ((code: number | null, stderr: string) => void) | null = null;
  private stderr = '';
  private closed = false;

  constructor(command: string[], env: NodeJS.ProcessEnv = process.env, cwd?: string) {
    const [exe, ...args] = command;
    this.child = spawn(exe as string, args, { stdio: ['pipe', 'pipe', 'pipe'], env, cwd });
    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');
    const splitter = new LineSplitter();
    this.child.stdout.on('data', (chunk: string) => {
      for (const line of splitter.push(chunk)) this.handle(line);
    });
    this.child.stderr.on('data', (chunk: string) => {
      this.stderr = (this.stderr + chunk).slice(-4000);
    });
    this.child.stdin.on('error', () => undefined); // the engine ended. The exit handler reports it
    this.child.on('error', (err) => {
      this.stderr += String(err);
      this.finish(null);
    });
    this.child.on('close', (code) => this.finish(code));
  }

  private finish(code: number | null): void {
    for (const [, p] of this.pending) p.reject(new Error('the shell engine stopped'));
    this.pending.clear();
    if (this.exitCb) this.exitCb(code, this.stderr);
  }

  private handle(line: string): void {
    const msg = parseLine(line);
    if (!msg) return;
    if ('event' in msg) {
      this.pending.get(msg.id)?.onOutput?.(msg.data);
      return;
    }
    if (!('id' in msg)) return;
    const p = this.pending.get(msg.id);
    if (!p) return;
    this.pending.delete(msg.id);
    if ('error' in msg) p.reject(new Error(msg.error));
    else p.resolve(msg.result as never);
  }

  private send<T>(method: string, params: unknown, onOutput?: (text: string) => void): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      if (this.closed) {
        reject(new Error('the shell engine is closed'));
        return;
      }
      const id = this.nextId++;
      this.pending.set(id, { resolve: resolve as (v: never) => void, reject, onOutput });
      this.child.stdin.write(encode(id, method, params));
    });
  }

  call<M extends keyof Methods>(method: M, params: Methods[M][0]): Promise<Methods[M][1]> {
    return this.send(method, params);
  }

  run(line: string, onOutput: (text: string) => void, columns?: number): Promise<RunResult> {
    return this.send<RunResult>('run', { line, columns }, onOutput);
  }

  onExit(cb: (code: number | null, stderr: string) => void): void {
    this.exitCb = cb;
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.child.stdin.end();
    setTimeout(() => this.child.kill(), 1500).unref();
  }
}
