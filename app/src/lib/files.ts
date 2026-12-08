import type { Workflow } from './types';

export function downloadWorkflow(name: string, workflow: Workflow) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ ...workflow, name }, null, 2) + '\n'], { type: 'application/json' }));
  a.download = `${name}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

// Asks for a .json file and returns its content and a name taken from it.
export function pickWorkflowFile(): Promise<{ name: string; workflow: Workflow } | null> {
  return new Promise((done, failed) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return done(null);
      try {
        const workflow = JSON.parse(await file.text()) as Workflow;
        const name = String(workflow.name || file.name.replace(/\.json$/, '')).toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^[^a-z]+/, '');
        done({ name, workflow });
      } catch {
        failed(new Error(`${file.name} is not a workflow (not JSON)`));
      }
    };
    input.click();
  });
}
