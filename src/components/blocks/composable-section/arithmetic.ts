// Small arithmetic grammar. No code evaluation, calls, property access or coercion.
export function calculate(source: string, inputs: Map<string, number>): number | null {
  if (!source || source.length > 240) return null
  const tokens = source.match(/[A-Za-z][A-Za-z0-9_]*|\d+(?:\.\d+)?|[^\s]/g) ?? []
  let i = 0
  function atom(): number {
    const token = tokens[i++]
    if (!token) return NaN
    if (token === '-') return -atom()
    if (token === '(') {
      const x = sum()
      return tokens[i++] === ')' ? x : NaN
    }
    return /^\d/.test(token) ? Number(token) : (inputs.get(token) ?? NaN)
  }
  function product() {
    let n = atom()
    while (tokens[i] === '*' || tokens[i] === '/') {
      const op = tokens[i++],
        x = atom()
      n = op === '*' ? n * x : x === 0 ? NaN : n / x
    }
    return n
  }
  function sum() {
    let n = product()
    while (tokens[i] === '+' || tokens[i] === '-') n += tokens[i++] === '+' ? product() : -product()
    return n
  }
  const answer = sum()
  return i === tokens.length && Number.isFinite(answer) ? answer : null
}
