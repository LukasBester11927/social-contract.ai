import type { LadderOperator, ScoringRule } from '../municipalities/sci-formulas';

/**
 * Reading a metric's `Score /10` formula into a {@link ScoringRule}.
 *
 * The workbook scores every metric with a formula over its raw value, and
 * those formulas are the methodology: eighty of them, each with thresholds of
 * its own, and nowhere else that states them. Reading them out of the file is
 * what lets a score be derived from the raw value on request instead of being
 * copied from the number Excel cached, which is whatever the sheet showed the
 * last time somebody saved it with calculation switched on.
 *
 * This is not an Excel evaluator and does not try to be. It parses the one
 * dialect the file uses, nested `IF` over comparisons against the row's own
 * raw value cell, and returns null for anything else. A formula it cannot
 * read is rejected at import with the formula quoted back, which is better
 * than guessing: a guessed ladder is a wrong score on a published page with
 * nothing to say it was guessed.
 */

type Token =
  | { type: 'name'; value: string }
  | { type: 'ref'; value: string }
  | { type: 'number'; value: number }
  | { type: 'string'; value: string }
  | { type: 'op'; value: LadderOperator | '<>' }
  | { type: 'punct'; value: '(' | ')' | ',' };

type Node =
  | { type: 'call'; name: string; args: Node[] }
  | { type: 'ref'; value: string }
  | { type: 'number'; value: number }
  | { type: 'string'; value: string }
  | { type: 'compare'; op: LadderOperator | '<>'; left: Node; right: Node };

/**
 * Split a formula into tokens.
 *
 * @returns Null on any character outside the dialect, which is how a formula
 *   that calls `VLOOKUP` or does arithmetic ends up refused rather than
 *   half-read.
 */
function tokenise(formula: string): Token[] | null {
  const tokens: Token[] = [];
  let at = 0;

  while (at < formula.length) {
    const rest = formula.slice(at);
    const space = /^\s+/.exec(rest);

    if (space) {
      at += space[0].length;
      continue;
    }

    // Before names, because `C10` would otherwise read as a function called C.
    const ref = /^\$?([A-Z]{1,3})\$?(\d+)(?![A-Z0-9(])/i.exec(rest);
    if (ref) {
      tokens.push({ type: 'ref', value: `${ref[1].toUpperCase()}${ref[2]}` });
      at += ref[0].length;
      continue;
    }

    const name = /^[A-Z][A-Z0-9.]*(?=\s*\()/i.exec(rest);
    if (name) {
      tokens.push({ type: 'name', value: name[0].toUpperCase() });
      at += name[0].length;
      continue;
    }

    const number = /^(\d+(\.\d*)?|\.\d+)/.exec(rest);
    if (number) {
      tokens.push({ type: 'number', value: Number(number[0]) });
      at += number[0].length;
      continue;
    }

    if (rest.startsWith('"')) {
      // Excel escapes a quote inside a string by doubling it.
      const string = /^"((?:[^"]|"")*)"/.exec(rest);
      if (!string) {
        return null;
      }
      tokens.push({ type: 'string', value: string[1].replace(/""/g, '"') });
      at += string[0].length;
      continue;
    }

    const op = /^(>=|<=|<>|=|<|>)/.exec(rest);
    if (op) {
      tokens.push({ type: 'op', value: op[0] as LadderOperator | '<>' });
      at += op[0].length;
      continue;
    }

    if (rest[0] === '(' || rest[0] === ')' || rest[0] === ',') {
      tokens.push({ type: 'punct', value: rest[0] });
      at += 1;
      continue;
    }

    // A unary minus on a number literal, the only arithmetic the file uses.
    const negative = /^-(\d+(\.\d*)?|\.\d+)/.exec(rest);
    if (negative) {
      tokens.push({ type: 'number', value: -Number(negative[1]) });
      at += negative[0].length;
      continue;
    }

    return null;
  }

  return tokens;
}

/**
 * Parse tokens into a tree.
 *
 * @returns Null when the tokens are not a single well-formed expression.
 */
function parse(tokens: Token[]): Node | null {
  let at = 0;

  const peek = (): Token | undefined => tokens[at];

  const operand = (): Node | null => {
    const token = tokens[at];

    if (!token) {
      return null;
    }

    at += 1;

    switch (token.type) {
      case 'ref':
      case 'number':
      case 'string':
        return { type: token.type, value: token.value } as Node;
      case 'name': {
        if (tokens[at]?.type !== 'punct' || tokens[at]?.value !== '(') {
          return null;
        }
        at += 1;

        const args: Node[] = [];

        // `IF(C10="",...)` style calls never take zero arguments in this file,
        // but an empty call is well formed and costs nothing to allow.
        if (!(peek()?.type === 'punct' && peek()?.value === ')')) {
          for (;;) {
            const arg = expression();
            if (!arg) {
              return null;
            }
            args.push(arg);

            const next = peek();
            if (next?.type === 'punct' && next.value === ',') {
              at += 1;
              continue;
            }
            break;
          }
        }

        const close = peek();
        if (close?.type !== 'punct' || close.value !== ')') {
          return null;
        }
        at += 1;

        return { type: 'call', name: token.value, args };
      }
      default:
        return null;
    }
  };

  const expression = (): Node | null => {
    const left = operand();
    const next = peek();

    if (!left || next?.type !== 'op') {
      return left;
    }

    at += 1;
    const right = operand();

    return right ? { type: 'compare', op: next.value, left, right } : null;
  };

  const tree = expression();

  return tree && at === tokens.length ? tree : null;
}

/** `IF(cond, then, else)`, or null when the node is anything else. */
function asIf(node: Node): { test: Node; then: Node; otherwise: Node } | null {
  return node.type === 'call' && node.name === 'IF' && node.args.length === 3
    ? { test: node.args[0], then: node.args[1], otherwise: node.args[2] }
    : null;
}

/**
 * A comparison of the raw value cell against a literal.
 *
 * Only this way round, `C10>=98`, because that is how every formula in the
 * file is written. `98<=C10` would need its operator mirrored, and reading it
 * wrongly inverts a whole ladder, so it is refused rather than supported on
 * trust.
 */
function asComparison(
  node: Node,
  rawCell: string,
): { op: LadderOperator | '<>'; literal: number | string } | null {
  if (
    node.type !== 'compare' ||
    node.left.type !== 'ref' ||
    node.left.value !== rawCell ||
    (node.right.type !== 'number' && node.right.type !== 'string')
  ) {
    return null;
  }

  return { op: node.op, literal: node.right.value };
}

/**
 * `IF(OR(C<min,C>max),"",C)`, the rule for a metric whose raw value already
 * is its score.
 */
function readRange(node: Node, rawCell: string): ScoringRule | null {
  const branch = asIf(node);

  if (
    !branch ||
    branch.test.type !== 'call' ||
    branch.test.name !== 'OR' ||
    branch.test.args.length !== 2 ||
    branch.then.type !== 'string' ||
    branch.then.value !== '' ||
    branch.otherwise.type !== 'ref' ||
    branch.otherwise.value !== rawCell
  ) {
    return null;
  }

  let min: number | null = null;
  let max: number | null = null;

  for (const arg of branch.test.args) {
    const comparison = asComparison(arg, rawCell);

    if (comparison?.op === '<' && typeof comparison.literal === 'number') {
      min = comparison.literal;
    } else if (comparison?.op === '>' && typeof comparison.literal === 'number') {
      max = comparison.literal;
    } else {
      return null;
    }
  }

  return min !== null && max !== null && min < max ? { kind: 'range', min, max } : null;
}

/**
 * A nested `IF` chain, over numbers or over phrases but not a mixture.
 *
 * Walked iteratively rather than recursively: the audit opinion formula
 * nests eleven deep, and a longer one should not be what finds the stack
 * limit.
 */
function readChain(node: Node, rawCell: string): ScoringRule | null {
  const steps: { op: LadderOperator; threshold: number; score: number }[] = [];
  const phrases: { phrase: string; score: number }[] = [];
  let current = node;

  for (;;) {
    const branch = asIf(current);

    if (!branch) {
      break;
    }

    const comparison = asComparison(branch.test, rawCell);

    if (!comparison || comparison.op === '<>' || branch.then.type !== 'number') {
      return null;
    }

    if (typeof comparison.literal === 'string') {
      if (comparison.op !== '=') {
        return null;
      }
      phrases.push({ phrase: comparison.literal, score: branch.then.value });
    } else {
      steps.push({
        op: comparison.op,
        threshold: comparison.literal,
        score: branch.then.value,
      });
    }

    current = branch.otherwise;
  }

  if (current.type !== 'number' || (steps.length > 0 && phrases.length > 0)) {
    return null;
  }

  if (phrases.length > 0) {
    return { kind: 'phrases', phrases, otherwise: current.value };
  }

  return steps.length > 0 ? { kind: 'ladder', steps, otherwise: current.value } : null;
}

/**
 * Turn a `Score /10` formula into the rule it applies.
 *
 * @param formula The cell's formula, with or without its leading `=`.
 * @param rawCell The address of the same row's raw value cell, `C10`. Found
 *   by its heading, like every other column, so the formula is checked
 *   against where the raw value actually is rather than against column C. A
 *   formula over any other cell is refused: it scores something other than
 *   the reading this row stores.
 * @returns The rule, or null when the formula is not one of the three shapes
 *   {@link ScoringRule} describes.
 */
export function parseScoreFormula(
  formula: string,
  rawCell: string,
): ScoringRule | null {
  const tokens = tokenise(formula.trim().replace(/^=/, ''));
  const tree = tokens ? parse(tokens) : null;
  const cell = rawCell.replace(/\$/g, '').toUpperCase();

  if (!tree) {
    return null;
  }

  return readRange(tree, cell) ?? readChain(tree, cell);
}
