import {
  DiscoveryEndPayload,
  DiscoveryFilePayload,
  DiscoveryStartPayload,
  EvaliphyError,
  EvaliphyReporter,
  RunEndPayload,
  RunStartPayload,
  TestFailPayload,
  TestPassPayload,
  TestRetryPayload,
  TestStartPayload
} from '@evaliphy/core';
import path from 'path';
import pc from 'picocolors';

export interface ConsoleReporterOptions {
  verbose?: boolean;
  showSlowAt?: number;
  compact?: boolean;
}

export class ConsoleReporter implements EvaliphyReporter {
  name = 'console-reporter';
  private options: Required<ConsoleReporterOptions>;
  private startTime: number = 0;
  private runTimestamp: string = '';
  private failures: TestFailPayload[] = [];
  private passedAssertions: number = 0;
  private failedAssertions: number = 0;
  private spinnerFrames = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  private spinnerIndex = 0;
  private spinnerTimer: ReturnType<typeof setInterval> | null = null;
  private currentTestName = '';

  constructor(options: ConsoleReporterOptions = {}) {
    this.options = {
      verbose: options.verbose ?? false,
      showSlowAt: options.showSlowAt ?? 1000,
      compact: options.compact ?? false,
    };
  }

  private startSpinner(testName: string) {
    if (!process.stdout.isTTY) return;
    this.currentTestName = testName;
    this.spinnerIndex = 0;
    const render = () => {
      const frame = this.spinnerFrames[this.spinnerIndex++ % this.spinnerFrames.length];
      process.stdout.write(`\r  ${pc.cyan(frame)} ${pc.dim(testName.substring(0, 40).padEnd(40))}`);
    };
    render();
    this.spinnerTimer = setInterval(render, 80);
  }

  private stopSpinner() {
    if (this.spinnerTimer !== null) {
      clearInterval(this.spinnerTimer);
      this.spinnerTimer = null;
    }
  }

  private formatDuration(ms: number): string {
    if (ms < 1000) return `${ms}ms`;
    return `${(ms / 1000).toFixed(2)}s`;
  }

  private getSeparator(): string {
    const width = Math.min(process.stdout.columns || 80, 80);
    return pc.dim('─'.repeat(width));
  }

  private countAssertions(result?: any): { passed: number; failed: number; total: number } {
    const assertions = result?.assertions;
    if (!assertions) return { passed: 0, failed: 0, total: 0 };

    let passed = 0;
    let failed = 0;

    if (Array.isArray(assertions)) {
      for (const assertion of assertions) {
        if (assertion?.passed) passed++;
        else failed++;
      }
    } else if (typeof assertions === 'object') {
      for (const list of Object.values(assertions)) {
        if (Array.isArray(list)) {
          for (const assertion of list) {
            if (assertion?.passed) passed++;
            else failed++;
          }
        }
      }
    }

    return { passed, failed, total: passed + failed };
  }

  private formatAssertionCount(counts: { passed: number; failed: number; total: number }): string {
    if (counts.total === 0) return '';
    const label = `${counts.passed}/${counts.total} assertions`;
    return counts.failed > 0 ? ` ${pc.yellow(`(${label})`)}` : ` ${pc.dim(`(${label})`)}`;
  }

  onRunStart(payload: RunStartPayload) {
    this.startTime = Date.now();
    this.runTimestamp = new Date().toISOString();
    this.failures = [];
    this.passedAssertions = 0;
    this.failedAssertions = 0;
    
    console.log(`\n ${pc.cyan(pc.bold('evaliphy'))} ${pc.dim('v1.0.0')}`);
    console.log(this.getSeparator());
    
    const details: [string, string][] = [
      ['Run ID', payload.runId],
      ['Model', payload.resolvedConfig.llmAsJudgeConfig?.model || 'default'],
      ['Timeout', payload.resolvedConfig.timeout ? `${payload.resolvedConfig.timeout}ms` : 'default'],
    ];

    details.forEach(([label, value]) => {
      console.log(` ${pc.dim(label.padEnd(10))} ${pc.white(value)}`);
    });
    console.log(this.getSeparator() + '\n');
  }

  onTestStart(payload: TestStartPayload) {
    this.startSpinner(payload.testName);
  }

  onTestPass(payload: TestPassPayload) {
    this.stopSpinner();
    const counts = this.countAssertions(payload.result);
    this.passedAssertions += counts.passed;
    this.failedAssertions += counts.failed;
    if (process.stdout.isTTY) {
      process.stdout.write('\r');
    }
    const duration = this.formatDuration(payload.duration);
    const durationStr = payload.duration > this.options.showSlowAt ? pc.yellow(duration) : pc.dim(duration);
    const assertionSuffix = this.formatAssertionCount(counts);
    console.log(`  ${pc.green('✓')} ${pc.white(payload.testName.padEnd(40))} ${durationStr.padStart(10)}${assertionSuffix}`);
  }

  onTestFail(payload: TestFailPayload) {
    this.stopSpinner();
    this.failures.push(payload);
    const counts = this.countAssertions(payload.result);
    this.passedAssertions += counts.passed;
    this.failedAssertions += counts.failed;
    if (process.stdout.isTTY) {
      process.stdout.write('\r');
    }
    const duration = this.formatDuration(payload.duration);
    const assertionSuffix = this.formatAssertionCount(counts);
    console.log(`  ${pc.red('✗')} ${pc.red(payload.testName.padEnd(40))} ${pc.red(duration).padStart(10)}${assertionSuffix}`);
  }

  onTestRetry(payload: TestRetryPayload) {
    this.stopSpinner();
    if (process.stdout.isTTY) {
      process.stdout.write('\r');
    }
    console.log(`  ${pc.yellow('↺')} ${pc.white(payload.testName.padEnd(40))} ${pc.dim(`(retry ${payload.attempt}/${payload.maxRetries})`).padStart(10)}`);
    this.startSpinner(payload.testName);
  }

  onRunEnd(payload: RunEndPayload) {
    if (this.failures.length > 0 && !this.options.compact) {
      console.log(`\n ${pc.bold(pc.red('Failures'))}`);
      
      this.failures.forEach((failure, index) => {
        console.log(`\n ${pc.red(`${index + 1}. ${failure.testName}`)}`);
        
        const error = failure.error;
        if (error.name === 'DeterministicAssertionError') {
            const result = (error as any).result;
            console.log(`    ${pc.red(`✗ ${result.assertionName} failed:`)}`);
            if (result.message) {
                console.log(`    ${pc.white(result.message)}`);
            }
            console.log(`    ${pc.white(result.reason)}`);
        } else if (error instanceof EvaliphyError) {
            console.log(`    ${pc.dim('Code:')}  ${pc.red(error.code)}`);
            console.log(`    ${pc.dim('Error:')} ${pc.white(error.message)}`);
            if (error.hint) {
                console.log(`    ${pc.dim('Hint:')}  ${pc.yellow(error.hint)}`);
            }
        } else {
            console.log(`    ${pc.dim('Error:')} ${pc.red(error.message)}`);
            if (error.stack && this.options.verbose) {
                console.log(`\n${pc.dim(error.stack)}`);
            }
        }
      });
    }

    const total = payload.passed + payload.failed;
    const totalAssertions = this.passedAssertions + this.failedAssertions;
    const duration = this.formatDuration(payload.duration);

    console.log('\n' + this.getSeparator());
    
    const summary = [
      pc.bold('Tests:       ') + (payload.failed > 0 ? pc.red(`${payload.failed} failed`) + pc.dim(', ') : '') + pc.green(`${payload.passed} passed`) + pc.dim(`, ${total} total`),
      pc.bold('Assertions:  ') + (this.failedAssertions > 0 ? pc.red(`${this.failedAssertions} failed`) + pc.dim(', ') : '') + pc.green(`${this.passedAssertions} passed`) + pc.dim(`, ${totalAssertions} total`),
      pc.bold('Time:        ') + pc.white(duration),
      pc.bold('Run ID:      ') + pc.dim(payload.runId),
      pc.bold('HTML Report: ') + pc.dim('reports/run-' + this.runTimestamp.replace(/[:.]/g, '-') + '/report.html')
    ];

    summary.forEach(line => console.log(` ${line}`));
    console.log(this.getSeparator() + '\n');

    if (payload.failed > 0) {
      console.log(`  ${pc.red(pc.bold('FAIL'))} ${pc.red('Run failed')}\n`);
    } else {
      console.log(`  ${pc.green(pc.bold('PASS'))} ${pc.green('Run passed')}\n`);
    }
  }

  onDiscoveryStart(payload: DiscoveryStartPayload) {
    console.log(`\n ${pc.dim('Discovering tests in')} ${pc.white(payload.dir)}...`);
  }

  onDiscoveryFile(payload: DiscoveryFilePayload) {
    console.log(`  ${pc.dim(path.relative(process.cwd(), payload.file))}`);
  }

  onDiscoveryEnd(payload: DiscoveryEndPayload) {
    console.log(`\n ${pc.dim('Found')} ${pc.white(payload.fileCount)} ${pc.dim('files,')} ${pc.white(payload.totalTests)} ${pc.dim('tests\n')}`);
  }
}
