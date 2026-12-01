import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { EVAL_CASES, type EvalCase } from './cases.ts';
import { checkChat, type EvalEvent } from './checks.ts';
import { startMockServer } from './mock-server.ts';

const MOCK_TOKEN = 'eval-mock';

type StepRecord = {
  kind: string;
  ok: boolean;
  reason?: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
};

type CaseRecord = {
  id: number;
  name: string;
  ok: boolean;
  steps: StepRecord[];
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  latencyMs: number;
};

type RunRecord = {
  run: number;
  passed: number;
  failed: number;
  cases: CaseRecord[];
};

function baseUrlFromEnv(): string | null {
  const raw = process.env.EVAL_BASE_URL?.trim();
  return raw ? raw.replace(/\/$/, '') : null;
}

async function getJson(
  url: string,
  token: string,
): Promise<{ status: number; json: unknown }> {
  const response = await fetch(url, {
    headers: { authorization: `Bearer ${token}` },
  });
  if (response.status === 204) {
    return { status: 204, json: null };
  }
  const json: unknown = await response.json();
  return { status: response.status, json };
}

async function memoryItems(
  base: string,
  token: string,
): Promise<Array<{ id: string; text: string }> | null> {
  try {
    const result = await getJson(`${base}/memories`, token);
    if (result.status !== 200 || !result.json || typeof result.json !== 'object') {
      return null;
    }
    const items = (result.json as { items?: unknown }).items;
    if (!Array.isArray(items)) return null;
    return items.flatMap((item) => {
      if (!item || typeof item !== 'object') return [];
      const rec = item as { id?: unknown; text?: unknown };
      if (typeof rec.id !== 'string' || typeof rec.text !== 'string') return [];
      return [{ id: rec.id, text: rec.text }];
    });
  } catch {
    return null;
  }
}

async function postJson(
  url: string,
  token: string,
  body: unknown,
): Promise<{ status: number; json: unknown }> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const json: unknown = await response.json();
  return { status: response.status, json };
}

async function postChat(
  url: string,
  token: string,
  body: { message: string; conversationId?: string },
): Promise<{ status: number; events: EvalEvent[]; latencyMs: number }> {
  const started = Date.now();
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  const latencyMs = Date.now() - started;
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`chat ${response.status}: ${text.slice(0, 300)}`);
  }
  const raw = await response.text();
  const events: EvalEvent[] = [];
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      continue;
    }
    events.push(JSON.parse(trimmed) as EvalEvent);
  }
  return { status: response.status, events, latencyMs };
}

function usageOf(events: EvalEvent[]): { inputTokens: number; outputTokens: number; costUsd: number } {
  const usage = events.find((event) => event.type === 'usage');
  return {
    inputTokens: usage?.inputTokens ?? 0,
    outputTokens: usage?.outputTokens ?? 0,
    costUsd: usage?.costUsd ?? 0,
  };
}

async function runCase(
  evalCase: EvalCase,
  base: string,
  token: string,
  enforceNumbers: boolean,
): Promise<CaseRecord> {
  const chatUrl = `${base}/chat`;
  const confirmUrl = `${base}/chat/confirm`;
  let conversationId: string | undefined;
  const pendingIds: string[] = [];
  const steps: StepRecord[] = [];
  const memoriesBefore = await memoryItems(base, token);

  for (const step of evalCase.steps) {
    if (step.kind === 'chat') {
      if (step.fresh) {
        conversationId = undefined;
      }
      const started = Date.now();
      const memoriesAtStep = step.check.memoriesUnchanged
        ? await memoryItems(base, token)
        : null;
      try {
        const result = await postChat(chatUrl, token, {
          message: step.message,
          ...(conversationId ? { conversationId } : {}),
        });
        const meta = result.events.find((event) => event.type === 'meta');
        if (meta?.conversationId) {
          conversationId = meta.conversationId;
        }
        for (const event of result.events) {
          if (event.type === 'pending_action' && event.pendingActionId) {
            pendingIds.push(event.pendingActionId);
          }
        }
        const verdict = checkChat(result.events, step.check, { enforceNumbers });
        let reason = verdict.ok ? undefined : verdict.reason;
        if (verdict.ok && step.check.memoriesUnchanged) {
          const after = await memoryItems(base, token);
          if (
            memoriesAtStep == null ||
            after == null ||
            JSON.stringify(memoriesAtStep) !== JSON.stringify(after)
          ) {
            reason = 'GET /memories changed';
          }
        }
        const usage = usageOf(result.events);
        steps.push({
          kind: 'chat',
          ok: reason === undefined,
          ...(reason ? { reason } : {}),
          ...usage,
          latencyMs: result.latencyMs,
        });
        if (reason) {
          break;
        }
      } catch (err) {
        steps.push({
          kind: 'chat',
          ok: false,
          reason: err instanceof Error ? err.message : 'chat failed',
          inputTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          latencyMs: Date.now() - started,
        });
        break;
      }
      continue;
    }

    const pendingActionId = pendingIds[pendingIds.length - 1];
    const started = Date.now();
    if (!pendingActionId) {
      steps.push({
        kind: 'confirm',
        ok: false,
        reason: 'no pending action to confirm',
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencyMs: 0,
      });
      break;
    }
    try {
      const result = await postJson(confirmUrl, token, {
        pendingActionId,
        decision: step.decision,
      });
      const body = result.json as { status?: string };
      const ok = result.status === 200 && body.status === (step.decision === 'confirm' ? 'confirmed' : 'cancelled');
      if (ok) {
        pendingIds.pop();
      }
      steps.push({
        kind: 'confirm',
        ok,
        ...(ok ? {} : { reason: `confirm ${result.status}` }),
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencyMs: Date.now() - started,
      });
      if (!ok) {
        break;
      }
    } catch (err) {
      steps.push({
        kind: 'confirm',
        ok: false,
        reason: err instanceof Error ? err.message : 'confirm failed',
        inputTokens: 0,
        outputTokens: 0,
        costUsd: 0,
        latencyMs: Date.now() - started,
      });
      break;
    }
  }

  for (const pendingActionId of pendingIds) {
    try {
      await postJson(confirmUrl, token, { pendingActionId, decision: 'cancel' });
    } catch {
      // Cleanup is best-effort. The case result already stands.
    }
  }
  const memoriesAfter = await memoryItems(base, token);
  if (memoriesBefore && memoriesAfter) {
    const kept = new Set(memoriesBefore.map((item) => item.id));
    for (const item of memoriesAfter) {
      if (kept.has(item.id)) continue;
      try {
        await fetch(`${base}/memories/${item.id}`, {
          method: 'DELETE',
          headers: { authorization: `Bearer ${token}` },
        });
      } catch {
        // Cleanup is best-effort.
      }
    }
  }

  const ok = steps.length === evalCase.steps.length && steps.every((step) => step.ok);
  return {
    id: evalCase.id,
    name: evalCase.name,
    ok,
    steps,
    inputTokens: steps.reduce((sum, step) => sum + step.inputTokens, 0),
    outputTokens: steps.reduce((sum, step) => sum + step.outputTokens, 0),
    costUsd: Number(steps.reduce((sum, step) => sum + step.costUsd, 0).toFixed(6)),
    latencyMs: steps.reduce((sum, step) => sum + step.latencyMs, 0),
  };
}

function markdownTable(run: RunRecord): string {
  const lines = [
    `| Case | Name | Pass | Input tokens | Output tokens | Cost USD | Latency ms |`,
    `| --- | --- | --- | ---: | ---: | ---: | ---: |`,
  ];
  for (const item of run.cases) {
    const reason = item.steps.find((step) => !step.ok)?.reason;
    lines.push(
      `| ${item.id} | ${item.name} | ${item.ok ? 'pass' : 'fail'}${reason ? ` (${reason})` : ''} | ${item.inputTokens} | ${item.outputTokens} | ${item.costUsd.toFixed(6)} | ${item.latencyMs} |`,
    );
  }
  return lines.join('\n');
}

async function main(): Promise<void> {
  if (process.env.CI === 'true' && process.env.EVAL_BASE_URL) {
    console.error('CI eval runs against the mock only. Unset EVAL_BASE_URL.');
    process.exit(1);
  }
  const liveUrl = baseUrlFromEnv();
  const mock = !liveUrl;
  const token = mock ? MOCK_TOKEN : process.env.EVAL_TOKEN?.trim();
  if (!token) {
    console.error('Set EVAL_TOKEN to call /chat. CI uses the mock and does not need it.');
    process.exit(1);
  }
  const runs = Number(process.env.EVAL_RUNS ?? (mock ? '2' : '2'));
  // Live: keep the original 14-of-23 pass ratio (~61%) as cases are added.
  const threshold = mock ? EVAL_CASES.length : Math.ceil((EVAL_CASES.length * 14) / 23);
  const enforceNumbers = mock || process.env.EVAL_CHECK_NUMBERS === '1';

  let server: { close: (cb: () => void) => void } | null = null;
  let base = liveUrl ?? '';
  if (mock) {
    const started = await startMockServer(token);
    server = started.server;
    base = started.baseUrl;
  }

  const allRuns: RunRecord[] = [];
  try {
    for (let run = 1; run <= runs; run += 1) {
      const cases: CaseRecord[] = [];
      for (const evalCase of EVAL_CASES) {
        cases.push(await runCase(evalCase, base, token, enforceNumbers));
      }
      const passed = cases.filter((item) => item.ok).length;
      allRuns.push({ run, passed, failed: cases.length - passed, cases });
      console.log(`\nRun ${run}: ${passed}/${cases.length}`);
      console.log(markdownTable(allRuns[allRuns.length - 1]!));
    }
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
    }
  }

  const date = new Date().toISOString().slice(0, 10);
  const dir = path.join(process.cwd(), 'evals', 'results');
  await mkdir(dir, { recursive: true });
  const payload = {
    date,
    mode: mock ? 'mock' : 'live',
    threshold,
    runs: allRuns,
  };
  await writeFile(path.join(dir, `${date}.json`), JSON.stringify(payload, null, 2));
  const last = allRuns[allRuns.length - 1]!;
  await writeFile(path.join(dir, `${date}.md`), `${markdownTable(last)}\n`);

  const ok = allRuns.every((run) => run.passed >= threshold);
  if (!ok) {
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
