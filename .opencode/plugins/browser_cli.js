import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// OpenCode v2 Promise plugin. Keep the capture/validation policy in the shared runner.
export default {
  id: 'library.browser-cli',
  async setup(ctx) {
    await ctx.tool.transform((editor) => {
      editor.add({
        name: 'browser_cli',
        description: 'Run one bounded Playwright CLI command. Use an explicit owned session for browser operations and close only that session.',
        options: { permission: 'browser_cli', codemode: false },
        input: {
          type: 'object',
          properties: {
            command: { type: 'string', description: 'One CLI command name, without flags or shell syntax.' },
            args: { type: 'array', items: { type: 'string' } },
            session: { type: 'string', description: 'Owned session name; omit for list, --version and --help.' },
          },
          required: ['command'],
          additionalProperties: false,
        },
        async execute(input, context) {
          if (context.agent !== 'verifier') throw new Error('browser_cli is restricted to Verifier.');
          await ctx.permission.assert({
            sessionID: context.sessionID,
            agent: context.agent,
            source: { type: 'tool', messageID: context.messageID, id: context.id },
            action: 'browser_cli', resources: [input.command], save: [input.command],
          });
          try {
            const runner = require('../../scripts/playwright-cli.cjs');
            const result = await runner.runCaptured(runner.validateInvocation(input), {
              cwd: ctx.location.directory, abortSignal: context.signal,
            });
            return { content: JSON.stringify(result), metadata: { ...result, session: input.session ?? null } };
          } catch (error) {
            const stderr = error instanceof Error ? error.message : String(error);
            return {
              content: JSON.stringify({ exitCode: 2, stdout: '', stderr, timedOut: false, aborted: false, durationMs: 0 }),
              metadata: { rejected: true },
            };
          }
        },
      });
    });
  },
};
