export type MathAstNode =
  | { kind: 'mi' | 'mn' | 'mo' | 'mtext'; text: string }
  | { kind: 'mrow'; children: MathAstNode[] }
  | { kind: 'mfrac'; num: MathAstNode; den: MathAstNode }
  | { kind: 'msqrt'; inner: MathAstNode }
  | { kind: 'msup'; base: MathAstNode; sup: MathAstNode }
  | { kind: 'msub'; base: MathAstNode; sub: MathAstNode }
  | { kind: 'msubsup'; base: MathAstNode; sub: MathAstNode; sup: MathAstNode };

const TEX_SYMBOLS: Record<string, string> = {
  alpha: 'α',
  beta: 'β',
  gamma: 'γ',
  delta: 'δ',
  epsilon: 'ε',
  varepsilon: 'ε',
  zeta: 'ζ',
  eta: 'η',
  theta: 'θ',
  iota: 'ι',
  kappa: 'κ',
  lambda: 'λ',
  mu: 'μ',
  nu: 'ν',
  xi: 'ξ',
  pi: 'π',
  rho: 'ρ',
  sigma: 'σ',
  tau: 'τ',
  phi: 'φ',
  varphi: 'φ',
  chi: 'χ',
  psi: 'ψ',
  omega: 'ω',
  Gamma: 'Γ',
  Delta: 'Δ',
  Theta: 'Θ',
  Lambda: 'Λ',
  Sigma: 'Σ',
  Phi: 'Φ',
  Psi: 'Ψ',
  Omega: 'Ω',
  infty: '∞',
  sum: '∑',
  prod: '∏',
  int: '∫',
  partial: '∂',
  nabla: '∇',
  pm: '±',
  mp: '∓',
  times: '×',
  div: '÷',
  cdot: '·',
  le: '≤',
  leq: '≤',
  ge: '≥',
  geq: '≥',
  ne: '≠',
  neq: '≠',
  approx: '≈',
  equiv: '≡',
  to: '→',
  rightarrow: '→',
  leftarrow: '←',
  Rightarrow: '⇒',
  Leftarrow: '⇐',
  leftrightarrow: '↔',
  Leftrightarrow: '⇔',
  in: '∈',
  notin: '∉',
  subset: '⊂',
  subseteq: '⊆',
  cup: '∪',
  cap: '∩',
  forall: '∀',
  exists: '∃',
  land: '∧',
  lor: '∨',
  neg: '¬',
  cdots: '⋯',
  ldots: '…',
  therefore: '∴',
  because: '∵',
  degree: '°',
};

const OPERATORS = new Set(['+', '-', '=', '<', '>', ',', ';', ':', '(', ')', '[', ']', '|', '/', '!']);

export function parseLatexToMathAst(input: string): MathAstNode {
  let pos = 0;
  const src = input.trim();

  const skipWs = () => {
    while (pos < src.length && /\s/.test(src[pos])) pos++;
  };

  const readBracedOrAtom = (): MathAstNode => {
    skipWs();
    if (pos >= src.length) return { kind: 'mrow', children: [] };
    if (src[pos] === '{') {
      pos++;
      const inner = parseSequence('}');
      if (src[pos] === '}') pos++;
      return inner;
    }
    return parseAtom();
  };

  const parseAtom = (): MathAstNode => {
    skipWs();
    if (pos >= src.length) return { kind: 'mrow', children: [] };
    const ch = src[pos];

    if (ch === '{') {
      pos++;
      const inner = parseSequence('}');
      if (src[pos] === '}') pos++;
      return inner;
    }

    if (ch === '\\') {
      pos++;
      const start = pos;
      while (pos < src.length && /[A-Za-z]/.test(src[pos])) pos++;
      const cmd = src.slice(start, pos);
      if (!cmd) {
        const escaped = src[pos] || '';
        pos++;
        return { kind: 'mo', text: escaped };
      }

      if (cmd === 'frac' || cmd === 'dfrac') {
        const num = readBracedOrAtom();
        const den = readBracedOrAtom();
        return { kind: 'mfrac', num, den };
      }
      if (cmd === 'sqrt') {
        skipWs();
        if (src[pos] === '[') {
          while (pos < src.length && src[pos] !== ']') pos++;
          if (src[pos] === ']') pos++;
        }
        return { kind: 'msqrt', inner: readBracedOrAtom() };
      }
      if (cmd === 'text' || cmd === 'mathrm' || cmd === 'mathbf') {
        skipWs();
        if (src[pos] === '{') {
          pos++;
          const txtStart = pos;
          while (pos < src.length && src[pos] !== '}') pos++;
          const txt = src.slice(txtStart, pos);
          if (src[pos] === '}') pos++;
          return { kind: 'mtext', text: txt };
        }
      }
      if (cmd === 'left' || cmd === 'right') {
        skipWs();
        const delim = src[pos] || '';
        if (delim === '\\') {
          pos++;
          const ds = pos;
          while (pos < src.length && /[A-Za-z]/.test(src[pos])) pos++;
          const dCmd = src.slice(ds, pos);
          return { kind: 'mo', text: dCmd === '{' || dCmd === '}' ? dCmd : TEX_SYMBOLS[dCmd] || dCmd };
        }
        pos++;
        return { kind: 'mo', text: delim === '.' ? '' : delim };
      }
      if (TEX_SYMBOLS[cmd]) {
        const sym = TEX_SYMBOLS[cmd];
        return { kind: /^[α-ωΑ-Ω]$/.test(sym) ? 'mi' : 'mo', text: sym };
      }
      return { kind: 'mi', text: cmd };
    }

    if (/[0-9]/.test(ch)) {
      const start = pos;
      while (pos < src.length && /[0-9.]/.test(src[pos])) pos++;
      return { kind: 'mn', text: src.slice(start, pos) };
    }

    if (/[A-Za-z]/.test(ch)) {
      pos++;
      return { kind: 'mi', text: ch };
    }

    pos++;
    return { kind: OPERATORS.has(ch) ? 'mo' : 'mi', text: ch };
  };

  const parseFactor = (): MathAstNode => {
    let base = parseAtom();
    let sub: MathAstNode | null = null;
    let sup: MathAstNode | null = null;

    while (true) {
      skipWs();
      if (src[pos] === '_' && !sub) {
        pos++;
        sub = readBracedOrAtom();
      } else if (src[pos] === '^' && !sup) {
        pos++;
        sup = readBracedOrAtom();
      } else {
        break;
      }
    }

    if (sub && sup) return { kind: 'msubsup', base, sub, sup };
    if (sup) return { kind: 'msup', base, sup };
    if (sub) return { kind: 'msub', base, sub };
    return base;
  };

  const parseSequence = (stopChar?: string): MathAstNode => {
    const children: MathAstNode[] = [];
    while (pos < src.length) {
      skipWs();
      if (pos >= src.length) break;
      if (stopChar && src[pos] === stopChar) break;
      const prev = pos;
      children.push(parseFactor());
      if (pos === prev) pos++;
    }
    return children.length === 1 ? children[0] : { kind: 'mrow', children };
  };

  return parseSequence();
}
