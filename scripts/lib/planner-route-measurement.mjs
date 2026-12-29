// Source-only counterpart of count_route_conditions in scripts/check-capability-routing.rs.
export function rustFunctionBody(source, signature) {
  const start = source.indexOf(signature);
  const open = start < 0 ? -1 : source.indexOf('{', start);
  if (open < 0) throw new Error(`Missing Rust function ${signature}`);
  let depth = 1;
  for (let index = open + 1; index < source.length; index += 1) {
    if (source[index] === '{') depth += 1;
    if (source[index] === '}' && --depth === 0) return source.slice(open + 1, index);
  }
  throw new Error(`Incomplete Rust function ${signature}`);
}

export function measurePlannerRouteArms(read) {
  const routes = [
    ['rust/src/agentic_coding/planner/request_routes.rs', 'fn plan_chat_step_routes('],
    ['rust/src/agentic_coding/planner.rs', 'fn plan_settled_routes('],
  ];
  return routes.reduce((total, [path, signature]) => {
    const body = rustFunctionBody(read(path), signature);
    const conditions = body.split(/\r?\n/u)
      .filter(line => line === '    if' || line.startsWith('    if '));
    return total + conditions.length;
  }, 0);
}
