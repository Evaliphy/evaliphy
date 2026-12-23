import { RunEndPayload, RunStartPayload, TestFailPayload, TestPassPayload } from '@evaliphy/core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ConsoleReporter } from '../src/console/index.js';

describe('ConsoleReporter', () => {
  let reporter: ConsoleReporter;
  let consoleSpy: any;

  beforeEach(() => {
    reporter = new ConsoleReporter();
    consoleSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
  });

  it('should log run start', () => {
    const payload: RunStartPayload = {
      runId: 'test-run',
      totalTests: 1,
      resolvedConfig: { llmAsJudgeConfig: { model: 'gpt-4o', provider: { type: 'openai' } } } as any
    };
    reporter.onRunStart(payload);
    expect(consoleSpy).toHaveBeenCalled();
    const calls = consoleSpy.mock.calls.join('\n');
    expect(calls).toContain('test-run');
    expect(calls).toContain('gpt-4o');
  });

  it('should log test pass', () => {
    const payload: TestPassPayload = {
      runId: 'test-run',
      testName: 'test-1',
      duration: 100
    };
    reporter.onTestPass(payload);
    expect(consoleSpy).toHaveBeenCalled();
    const calls = consoleSpy.mock.calls.join('\n');
    expect(calls).toContain('✓');
    expect(calls).toContain('test-1');
    expect(calls).toContain('100ms');
  });

  it('should log test fail', () => {
    const payload: TestFailPayload = {
      runId: 'test-run',
      testName: 'test-2',
      duration: 200,
      error: new Error('failed')
    };
    reporter.onTestFail(payload);
    expect(consoleSpy).toHaveBeenCalled();
    const calls = consoleSpy.mock.calls.join('\n');
    expect(calls).toContain('✗');
    expect(calls).toContain('test-2');
    expect(calls).toContain('200ms');
  });

  it('should log run end summary', () => {
    const payload: RunEndPayload = {
      runId: 'test-run',
      passed: 1,
      failed: 1,
      duration: 300
    };
    reporter.onRunEnd(payload);
    expect(consoleSpy).toHaveBeenCalled();
    const calls = consoleSpy.mock.calls.join('\n');
    expect(calls).toContain('1 passed');
    expect(calls).toContain('1 failed');
    expect(calls).toContain('Assertions:');
    expect(calls).toContain('0 passed');
    expect(calls).toContain('0 total');
    expect(calls).toContain('300ms');
  });

  it('should display per-test and total assertion counts for array assertions', () => {
    reporter.onRunStart({
      runId: 'test-run',
      totalTests: 2,
      resolvedConfig: { llmAsJudgeConfig: { model: 'gpt-4o', provider: { type: 'openai' } } } as any
    });

    reporter.onTestPass({
      runId: 'test-run',
      testName: 'test-pass',
      duration: 120,
      result: {
        assertions: [
          { name: 'toContain', passed: true },
          { name: 'toBeFaithful', passed: true },
        ],
      },
    });

    reporter.onTestFail({
      runId: 'test-run',
      testName: 'test-fail',
      duration: 180,
      error: new Error('failed'),
      result: {
        assertions: [
          { name: 'toContain', passed: true },
          { name: 'toBeRelevant', passed: false },
        ],
      },
    });

    reporter.onRunEnd({
      runId: 'test-run',
      passed: 1,
      failed: 1,
      duration: 300,
    });

    const output = consoleSpy.mock.calls.map((args: unknown[]) => args.join(' ')).join('\n');
    expect(output).toContain('(2/2 assertions)');
    expect(output).toContain('(1/2 assertions)');
    expect(output).toContain('Assertions:');
    expect(output).toContain('1 failed');
    expect(output).toContain('3 passed');
    expect(output).toContain('4 total');
  });

  it('should count grouped assertion records and reset counts on new run', () => {
    reporter.onRunStart({
      runId: 'run-1',
      totalTests: 1,
      resolvedConfig: { llmAsJudgeConfig: { model: 'gpt-4o', provider: { type: 'openai' } } } as any
    });
    reporter.onTestPass({
      runId: 'run-1',
      testName: 'grouped-test',
      duration: 50,
      result: {
        assertions: {
          toContain: [{ passed: true }, { passed: false }],
          toBeCoherent: [{ passed: true }],
        },
      },
    });
    reporter.onRunEnd({ runId: 'run-1', passed: 1, failed: 0, duration: 50 });

    consoleSpy.mockClear();
    reporter.onRunStart({
      runId: 'run-2',
      totalTests: 1,
      resolvedConfig: { llmAsJudgeConfig: { model: 'gpt-4o', provider: { type: 'openai' } } } as any
    });
    reporter.onTestPass({
      runId: 'run-2',
      testName: 'fresh-test',
      duration: 25,
      result: { assertions: [{ name: 'toContain', passed: true }] },
    });
    reporter.onRunEnd({ runId: 'run-2', passed: 1, failed: 0, duration: 25 });

    const run2Output = consoleSpy.mock.calls.map((args: unknown[]) => args.join(' ')).join('\n');
    expect(run2Output).toContain('(1/1 assertions)');
    expect(run2Output).toContain('1 passed');
    expect(run2Output).toContain('1 total');
    expect(run2Output).not.toContain('failed');
  });
});
