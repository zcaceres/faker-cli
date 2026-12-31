import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import * as ts from 'typescript';
import type { MetadataCatalog, MethodMetadata, ParamMetadata } from '../../catalog/nouns.ts';
import { getFakerCatalog } from '../faker/engine.ts';

type ParsedDtsFile = {
  readonly path: string;
  readonly text: string;
  readonly sf: ts.SourceFile;
};

const readFakerTypesEntry = (): string => {
  const req = createRequire(import.meta.url);
  const pkgPath = req.resolve('@faker-js/faker/package.json');
  const pkgDir = dirname(pkgPath);
  const raw: unknown = JSON.parse(readFileSync(pkgPath, 'utf8'));
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('Failed to parse @faker-js/faker/package.json');
  }
  const exportsField: unknown = Reflect.get(raw, 'exports');
  let relTypes: unknown;
  if (typeof exportsField === 'object' && exportsField !== null) {
    const dotExport: unknown = Reflect.get(exportsField, '.');
    if (typeof dotExport === 'object' && dotExport !== null) {
      relTypes = Reflect.get(dotExport, 'types');
    }
  }
  if (typeof relTypes !== 'string') {
    relTypes = Reflect.get(raw, 'types');
  }
  if (typeof relTypes !== 'string') {
    throw new Error('Could not resolve types entrypoint from @faker-js/faker/package.json');
  }
  return resolve(pkgDir, relTypes);
};

const loadReachableDtsFiles = (entryPath: string): readonly ParsedDtsFile[] => {
  const visited = new Set<string>();
  const queue: string[] = [entryPath];
  const files: ParsedDtsFile[] = [];

  while (queue.length > 0) {
    const filePath = queue.shift();
    if (filePath === undefined || visited.has(filePath)) continue;
    visited.add(filePath);

    const text = readFileSync(filePath, 'utf8');
    const sf = ts.createSourceFile(filePath, text, ts.ScriptTarget.Latest, true);
    files.push({ path: filePath, text, sf });

    ts.forEachChild(sf, (node) => {
      if (
        (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
        node.moduleSpecifier !== undefined &&
        ts.isStringLiteral(node.moduleSpecifier)
      ) {
        const spec = node.moduleSpecifier.text;
        if (spec.startsWith('./') || spec.startsWith('../')) {
          const targetRel = spec.endsWith('.d.ts') ? spec : spec.replace(/\.js$/, '.d.ts');
          queue.push(resolve(dirname(filePath), targetRel));
        }
      }
    });
  }

  return files;
};

const simplifyType = (raw: string): string =>
  raw
    .replace(/\/\*\*[\s\S]*?\*\//g, '')
    .replace(/\s+/g, ' ')
    .trim();

const commentToText = (comment: string | ts.NodeArray<ts.JSDocComment> | undefined): string => {
  if (comment === undefined) return '';
  if (typeof comment === 'string') return comment;
  return comment.map((part) => part.text).join('');
};

const extractFirstSentence = (rawComment: string): string => {
  const withoutFences = rawComment.replace(/```[\s\S]*?```/g, '');
  const cleaned = withoutFences
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned === '') return '';

  let parenDepth = 0;
  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '(') {
      parenDepth++;
    } else if (ch === ')' && parenDepth > 0) {
      parenDepth--;
    } else if (ch === '.' && parenDepth === 0) {
      const next = cleaned[i + 1];
      if (next === undefined || /\s/.test(next)) {
        return cleaned.slice(0, i + 1).trim();
      }
    }
  }

  return cleaned.endsWith(':') ? `${cleaned.slice(0, -1).trim()}.` : cleaned;
};

const splitTopLevelArgs = (raw: string): readonly string[] => {
  const args: string[] = [];
  let start = 0;
  let depth = 0;
  let quote: "'" | '"' | '`' | undefined;
  let escaped = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === undefined) continue;
    if (quote !== undefined) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
    } else if (ch === '(' || ch === '[' || ch === '{') {
      depth++;
    } else if (ch === ')' || ch === ']' || ch === '}') {
      depth--;
    } else if (ch === ',' && depth === 0) {
      args.push(raw.slice(start, i).trim());
      start = i + 1;
    }
  }
  const tail = raw.slice(start).trim();
  if (tail !== '') args.push(tail);
  return args;
};

const tryNormalizeJsLiteralToJson = (raw: string): string | undefined => {
  try {
    return JSON.stringify(JSON.parse(raw));
  } catch {
    // Convert simple JS object/array literals (unquoted keys, single-quoted strings, BigInt suffixes, trailing commas)
  }
  const converted = raw
    .replace(/'([^'\\]*(?:\\.[^'\\]*)*)'/g, (_, inner: string) => `"${inner.replace(/"/g, '\\"')}"`)
    .replace(/([{,]\s*)([A-Za-z_$][A-Za-z0-9_$]*)(\s*:)/g, '$1"$2"$3')
    .replace(/([:[\s,])(-?\d+)n\b/g, '$1$2')
    .replace(/,\s*([}\]])/g, '$1');
  try {
    return JSON.stringify(JSON.parse(converted));
  } catch {
    return undefined;
  }
};

const formatCliArg = (arg: string): string => {
  if (/^-?\d+n$/.test(arg)) {
    return arg.slice(0, -1);
  }
  if (arg.startsWith('{') || arg.startsWith('[')) {
    const normalized = tryNormalizeJsLiteralToJson(arg);
    if (normalized !== undefined) return `'${normalized}'`;
    return `'${arg}'`;
  }
  return arg;
};

const findClosingParen = (text: string, openIdx: number): number => {
  let depth = 0;
  let quote: "'" | '"' | '`' | undefined;
  let escaped = false;

  for (let i = openIdx; i < text.length; i++) {
    const ch = text[i];
    if (ch === undefined) continue;
    if (quote !== undefined) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === quote) {
        quote = undefined;
      }
      continue;
    }
    if (ch === "'" || ch === '"' || ch === '`') {
      quote = ch;
    } else if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
};

const toCliExample = (rawLine: string, fullPath: string): string | undefined => {
  const prefix = `faker.${fullPath}(`;
  if (!rawLine.startsWith(prefix)) return undefined;

  const openIdx = prefix.length - 1;
  const closeIdx = findClosingParen(rawLine, openIdx);
  if (closeIdx === -1) return undefined;

  const rawArgs = rawLine.slice(openIdx + 1, closeIdx).trim();
  const trailing = rawLine.slice(closeIdx + 1).trim();
  if (trailing !== '' && !trailing.startsWith('//')) return undefined;

  const comment = trailing !== '' ? `  # ${trailing.replace(/^\/\/\s*/, '')}` : '';
  if (rawArgs === '') {
    return `faker ${fullPath}${comment}`;
  }

  const args = splitTopLevelArgs(rawArgs);
  if (fullPath === 'helpers.uniqueArray') {
    const firstArg = args[0] ?? '';
    if (!firstArg.startsWith('[')) return undefined;
  }

  const formattedArgs = args.map(formatCliArg).join(' ');
  return `faker ${fullPath} ${formattedArgs}${comment}`;
};

const extractExamples = (member: ts.MethodDeclaration, fullPath: string): readonly string[] => {
  const docs = ts.getJSDocCommentsAndTags(member);
  const examples: string[] = [];

  for (const doc of docs) {
    if (!ts.isJSDoc(doc) || doc.tags === undefined) continue;
    for (const tag of doc.tags) {
      if (tag.tagName.text !== 'example') continue;
      const body = commentToText(tag.comment);
      for (const line of body.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('faker.')) continue;
        const converted = toCliExample(trimmed, fullPath);
        if (converted !== undefined && !examples.includes(converted)) {
          examples.push(converted);
          if (examples.length >= 3) return examples;
        }
      }
    }
  }
  return examples;
};

const extractDescription = (member: ts.MethodDeclaration): string => {
  const docs = ts.getJSDocCommentsAndTags(member);
  for (const doc of docs) {
    if (!ts.isJSDoc(doc)) continue;
    const text = commentToText(doc.comment);
    const sentence = extractFirstSentence(text);
    if (sentence !== '') return sentence;
  }
  return '';
};

const extractMethodMetadata = (
  member: ts.MethodDeclaration,
  sourceText: string,
  sf: ts.SourceFile,
  fullPath: string,
): MethodMetadata => {
  const params: ParamMetadata[] = [];
  for (const param of member.parameters) {
    const name = ts.isIdentifier(param.name) ? param.name.text : param.name.getText(sf);
    const optional = param.questionToken !== undefined || param.initializer !== undefined;
    const type = param.type !== undefined ? simplifyType(sourceText.slice(param.type.pos, param.type.end)) : 'unknown';
    params.push({ name, type, optional });
  }

  const returnType =
    member.type !== undefined ? simplifyType(sourceText.slice(member.type.pos, member.type.end)) : 'unknown';

  return {
    params,
    returnType,
    description: extractDescription(member),
    examples: extractExamples(member, fullPath),
  };
};

export const extractFakerMetadata = (): MetadataCatalog => {
  const entryPath = readFakerTypesEntry();
  const files = loadReachableDtsFiles(entryPath);

  const classMap = new Map<
    string,
    { readonly node: ts.ClassDeclaration; readonly text: string; readonly sf: ts.SourceFile }
  >();
  for (const { sf, text } of files) {
    ts.forEachChild(sf, (node) => {
      if (ts.isClassDeclaration(node) && node.name !== undefined) {
        classMap.set(node.name.text, { node, text, sf });
      }
    });
  }

  const moduleClassMap = new Map<string, string>();
  const collectModuleProps = (className: string): void => {
    const entry = classMap.get(className);
    if (entry === undefined) return;
    if (entry.node.heritageClauses !== undefined) {
      for (const clause of entry.node.heritageClauses) {
        for (const expr of clause.types) {
          if (ts.isIdentifier(expr.expression)) {
            collectModuleProps(expr.expression.text);
          }
        }
      }
    }
    for (const member of entry.node.members) {
      if (
        ts.isPropertyDeclaration(member) &&
        member.name !== undefined &&
        ts.isIdentifier(member.name) &&
        member.type !== undefined &&
        ts.isTypeReferenceNode(member.type) &&
        ts.isIdentifier(member.type.typeName)
      ) {
        moduleClassMap.set(member.name.text, member.type.typeName.text);
      }
    }
  };
  collectModuleProps('Faker');

  const catalog = getFakerCatalog();
  const methods: Record<string, MethodMetadata> = {};

  for (const modName of Object.keys(catalog.modules).sort()) {
    const callableMethods = new Set(catalog.modules[modName] ?? []);
    const className = moduleClassMap.get(modName);
    const collected = new Map<string, MethodMetadata>();

    const walkClass = (clsName: string | undefined): void => {
      if (clsName === undefined) return;
      const entry = classMap.get(clsName);
      if (entry === undefined) return;
      const classOwn = new Map<string, MethodMetadata>();
      for (const member of entry.node.members) {
        if (!ts.isMethodDeclaration(member) || member.name === undefined || !ts.isIdentifier(member.name)) continue;
        const methodName = member.name.text;
        if (!callableMethods.has(methodName) || collected.has(methodName)) continue;
        const fullPath = `${modName}.${methodName}`;
        classOwn.set(methodName, extractMethodMetadata(member, entry.text, entry.sf, fullPath));
      }
      for (const [methodName, meta] of classOwn) {
        collected.set(methodName, meta);
      }
      if (entry.node.heritageClauses !== undefined) {
        for (const clause of entry.node.heritageClauses) {
          for (const expr of clause.types) {
            if (ts.isIdentifier(expr.expression)) {
              walkClass(expr.expression.text);
            }
          }
        }
      }
    };
    walkClass(className);

    for (const methodName of [...callableMethods].sort()) {
      const meta = collected.get(methodName);
      if (meta !== undefined) {
        methods[`${modName}.${methodName}`] = meta;
      }
    }
  }

  return { methods };
};
