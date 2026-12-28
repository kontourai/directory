// Run with node examples/site-actions.mjs. All records are fictional and in memory.
import assert from 'node:assert/strict';
import { createHelper, HelperError } from '@kontourai/directory';

const tasks = new Map([['example', { title: 'Check opening hours', done: false, version: 1 }]]);
const helper = createHelper({
  scope: c => [c.site, c.user, c.role],
  tools: [
    { kind: 'look', name: 'tasks', label: 'Review tasks', about: 'Show the current task', words: ['tasks'],
      run: async c => {
        const task = tasks.get(c.site);
        return { summary: task.done ? 'All done.' : task.title,
          next: c.role === 'editor' && !task.done ? [{ label: 'Review change', tool: 'finish', input: {} }] : [] };
      } },
    { kind: 'change', name: 'finish', label: 'Finish task', about: 'Prepare to mark the task done',
      allowed: c => c.role === 'editor',
      plan: async c => {
        const task = tasks.get(c.site);
        if (task.done) throw new HelperError('Already done.');
        return { label: 'Mark done', summary: `Mark “${task.title}” done?`, basis: task.version };
      },
      apply: async (c, input, version) => {
        // Production storage should do this in one conditional update or transaction.
        const task = tasks.get(c.site);
        if (task.version !== version || task.done) throw new HelperError('Refresh the task.');
        task.done = true;
        task.version++;
        return { summary: 'Task completed.' };
      } },
  ],
});

// In a site these contexts come from a fresh authenticated session on each request.
const editor = { site: 'example', user: 'a', role: 'editor' };
const viewer = { ...editor, user: 'b', role: 'viewer' };
assert.deepEqual(helper.list(viewer).map(t => t.name), ['tasks']);
const button = await helper.call(editor, 'tasks', {});
const chat = await helper.ask(editor, { message: 'Show tasks', history: [] },
  { about: 'Help with site tasks.', model: { off: 'Local guidance' } });
assert.deepEqual(chat.outcomes[0], button);

const step = button.report.next[0];
const preview = await helper.call(editor, step.tool, step.input);
assert.equal(preview.state, 'confirm');
assert.equal((await helper.call(viewer, step.tool, step.input)).state, 'refused');
assert.equal(tasks.get(editor.site).done, false);

// Only the signed-in site's confirmation control calls this. Simulate two concurrent clicks.
const confirm = () => helper.confirm(editor, preview.tool, preview.input, preview.revision);
const results = await Promise.all([confirm(), confirm()]);
assert.equal(results.filter(r => r.state === 'done').length, 1);
assert.equal(tasks.get(editor.site).version, 2);
