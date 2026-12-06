import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config } from '../config.js';
import { AppError } from '../errors.js';

export interface PiRunResult {
  text: string;
  durationMs: number;
}

const MAX_OUTPUT_BYTES = 100_000;

/**
 * Runs Pi in one-shot print mode.
 *
 * Why a subprocess instead of the SDK:
 * - the agent loop is isolated from the web process
 * - a broken/expensive model call cannot block Fastify
 * - the same integration works on any machine with `pi` installed
 *
 * The caller is responsible for only passing sanitized, tenant-scoped input.
 */
export async function runPi(
  prompt: string,
  options: { mcpConfig?: Record<string, unknown>; restrictTools?: boolean } = {}
): Promise<PiRunResult> {
  if (!config.aiEnabled) {
    throw new AppError('AI is disabled. Set AI_ENABLED=true to enable.', 503, 'ai_disabled');
  }

  const started = Date.now();
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'opspilot-ai-'));
  if (options.mcpConfig) {
    const piDir = path.join(workspace, '.pi');
    fs.mkdirSync(piDir, { recursive: true });
    fs.writeFileSync(path.join(piDir, 'mcp.json'), JSON.stringify(options.mcpConfig, null, 2));
  }

  return new Promise<PiRunResult>((resolve, reject) => {
    // On Windows, spawning a .cmd shim without a shell fails with EINVAL.
    // `PI_CLI_JS` points at Pi's JS entry so we can call node directly and
    // avoid shell quoting/injection entirely.
    const command = config.piCliJs ? process.execPath : config.piBin;
    const baseArgs = [
      ...(options.restrictTools
        ? ['--approve', '--no-builtin-tools', '--no-skills', '--no-context-files', '--no-session']
        : []),
      '-p',
      '--model',
      config.piModel,
      prompt
    ];
    const args = config.piCliJs ? [config.piCliJs, ...baseArgs] : baseArgs;
    const child = spawn(command, args, {
      cwd: workspace,
      env: { ...process.env, NO_COLOR: '1' },
      stdio: ['ignore', 'pipe', 'pipe']
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    let outputSize = 0;

    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fs.rmSync(workspace, { recursive: true, force: true });
      if (error) {
        reject(error);
        return;
      }
      const text = stdout.trim();
      if (!text) {
        reject(new AppError(`Pi returned no output: ${stderr.slice(-500)}`, 502, 'ai_empty'));
        return;
      }
      resolve({ text, durationMs: Date.now() - started });
    };

    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(new AppError(`Pi timed out after ${config.aiTimeoutMs}ms`, 504, 'ai_timeout'));
    }, config.aiTimeoutMs);

    child.stdout.on('data', (chunk: Buffer) => {
      outputSize += chunk.length;
      if (outputSize > MAX_OUTPUT_BYTES) {
        child.kill('SIGKILL');
        finish(new AppError('Pi output exceeded the size limit', 502, 'ai_output_too_large'));
        return;
      }
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 20_000) stderr = stderr.slice(-20_000);
    });
    child.on('error', (error) => finish(new AppError(`Failed to start Pi: ${error.message}`, 500, 'ai_spawn')));
    child.on('close', (code) => {
      if (code !== 0) {
        finish(new AppError(`Pi exited with code ${code}: ${stderr.slice(-500)}`, 502, 'ai_failed'));
        return;
      }
      finish();
    });
  });
}
