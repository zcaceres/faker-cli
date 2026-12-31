import type { Command } from './command.ts';
import { commands as allCommands } from './commands/index.ts';
import { createWorld, type World } from './world.ts';

/**
 * A harness session: one world, and the commands you run against it. Domain code keeps no state; everything lives in the
 * world's mocks, so `reset` starts the session over.
 */
export type Session = { exec: (line: string) => Promise<string[]> };

const tokenizeLine = (line: string): string[] => {
  const tokens: string[] = [];
  let current = '';
  let inQuotes = false;
  let escaped = false;
  let depth = 0;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === undefined) continue;

    if (inQuotes) {
      current += ch;
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inQuotes = false;
      }
      continue;
    }

    if (/\s/.test(ch) && depth === 0) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === '{' || ch === '[') {
      depth++;
    } else if ((ch === '}' || ch === ']') && depth > 0) {
      depth--;
    }
    current += ch;
  }

  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
};

export const createSession = ({
  connect = createWorld,
  commands = allCommands,
}: {
  connect?: () => World;
  commands?: Readonly<Record<string, Command>>;
} = {}): Session => {
  let world = connect();

  return {
    exec: async (line) => {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) return [];
      const [name, ...args] = tokenizeLine(trimmed);
      if (!name) return [];
      if (name === 'help') return help(commands);
      if (name === 'reset') {
        world = connect();
        return ['the world is back to its fixtures'];
      }
      const command = Object.hasOwn(commands, name) ? commands[name] : undefined;
      if (!command) return [`error: unknown command "${name}"; try help`];
      const result = await command.run(args, world);
      return result.ok ? [...result.value] : [`error: ${result.error}`];
    },
  };
};

const help = (commands: Readonly<Record<string, Command>>): string[] => {
  const section = (title: string, kind: Command['kind']) => {
    const lines = Object.values(commands)
      .filter((command) => command.kind === kind)
      .flatMap((command) => [`  ${command.usage}`, `      ${command.summary}`]);
    return [title, ...(lines.length > 0 ? lines : ['  (none yet)'])];
  };
  return [
    ...section('What users do:', 'domain'),
    ...section('What the world does:', 'world'),
    'The harness:',
    '  help',
    '      this list',
    '  reset',
    '      the world back to its fixtures',
  ];
};
