import { parse } from '@typescript-eslint/typescript-estree';
import type { TSESTree } from '@typescript-eslint/types';

export function parseSource(source: string, filePath: string): TSESTree.Program {
  const isJsx = filePath.endsWith('.tsx') || filePath.endsWith('.jsx');
  return parse(source, {
    loc: true,
    range: true,
    jsx: isJsx,
    comment: false,
    tokens: false,
    errorOnUnknownASTType: false,
  });
}
