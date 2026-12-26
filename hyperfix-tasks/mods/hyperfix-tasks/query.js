// The Hyperfix filter model: pills on one side, query-language text on the other.
//
// A plain JS port of the web UI's `frontend/app/utils/filters.ts` (HF-201, HF-321), so both
// read and write the same clauses. The grammar itself is the backend's; this side only handles
// the plain `field op value` clauses a pill can stand for. Everything else stays text.
//
// State is { values: { [field]: value[] }, query?: string }. `values` are the included pills.
// Exclusions live in `query` as `field != value` clauses, next to anything no pill can say.

export const MAX_QUERY = 500;

const CLAUSE =
  /^([A-Za-z_][A-Za-z0-9_]*)\s*(is\s+not\s+empty|is\s+empty|not\s+in|in|==|!=|<>|>=|<=|=|>|<|~)\s*([\s\S]*)$/i;
/** Where the query lexer ends a bare word. */
const BARE_STOP = /[\s(),=!<>~"']/;
const KEYWORDS = /^(and|or|not|in|is|empty)$/i;

const unique = (list) => [...new Set(list)];

/** Field declarations; `choices` maps a field key to the values its pill offers. */
export function filterSpec(choices) {
  const field = (key, aliases, operators, extra = {}) => ({
    key,
    aliases,
    operators,
    choices: (choices[key] ?? []).map(String),
    ...extra,
  });
  return [
    field("project", ["project", "proj"], ["=", "in", "~"]),
    field("status", ["status", "state"], ["=", "in", "~"]),
    field("priority", ["priority", "prio", "p"], ["=", "in", ">", ">=", "<", "<="], {
      numeric: true,
      choices: ["0", "1", "2", "3", "4"],
    }),
    // The API ANDs one clause per label, where `label in (…)` ORs them, so a label is only `=`.
    field("label", ["label", "labels", "tag"], ["="], { all: true }),
    field("module", ["module", "mod", "repo"], ["=", "in"]),
  ];
}

export function emptyValues(spec) {
  return Object.fromEntries(spec.map((f) => [f.key, []]));
}

function isKeywordAt(text, index) {
  // The lexer also ends a word at a quote or a parenthesis: `"open"or "done"` is two clauses.
  const before = text[index - 1];
  if (before !== undefined && !/[\s)'"]/.test(before)) return null;
  const keyword = /^(and|or)(?![A-Za-z0-9_])/i.exec(text.slice(index))?.[1]?.toLowerCase();
  if (!keyword) return null;
  const after = text[index + keyword.length];
  return after === undefined || /[\s("']/.test(after) ? keyword : null;
}

/** Visit each `and`/`or` that is a keyword rather than quoted text or inside parentheses. */
function topLevelKeywords(text, visit) {
  let depth = 0;
  let quote = "";
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quote) {
      if (char === "\\") i += 1;
      else if (char === quote) quote = "";
    } else if (char === '"' || char === "'") quote = char;
    else if (char === "(") depth += 1;
    else if (char === ")") depth = Math.max(0, depth - 1);
    else if (depth === 0) {
      const keyword = isKeywordAt(text, i);
      if (keyword) {
        visit(keyword, i);
        i += keyword.length - 1;
      }
    }
  }
}

function splitClauses(text) {
  const clauses = [];
  let start = 0;
  topLevelKeywords(text, (keyword, index) => {
    if (keyword !== "and") return;
    clauses.push(text.slice(start, index).trim());
    start = index + 3;
  });
  clauses.push(text.slice(start).trim());
  return clauses.filter((clause) => clause !== "");
}

function hasTopLevelOr(text) {
  let found = false;
  topLevelKeywords(text, (keyword) => {
    if (keyword === "or") found = true;
  });
  return found;
}

/** A value the query lexer reads back unchanged, quoted when a bare word would not survive. */
function queryValue(value) {
  if (value !== "" && !KEYWORDS.test(value) && !/\\/.test(value) && !BARE_STOP.test(value)) return value;
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/** One value at the start of `text`, as the lexer would read it. */
function readValue(text) {
  const quote = text[0];
  if (quote === '"' || quote === "'") {
    let value = "";
    for (let i = 1; i < text.length; i += 1) {
      if (text[i] === "\\" && i + 1 < text.length) {
        i += 1;
        value += text[i];
      } else if (text[i] === quote) return { value, end: i + 1 };
      else value += text[i];
    }
    return null;
  }
  let end = 0;
  while (end < text.length && !BARE_STOP.test(text[end])) end += 1;
  return end ? { value: text.slice(0, end), end } : null;
}

/** `a, "two words", c` inside `(…)`, or null when it is not a plain value list. */
function readList(text) {
  const trimmed = text.trim();
  if (!trimmed.startsWith("(") || !trimmed.endsWith(")")) return null;
  const values = [];
  let rest = trimmed.slice(1, -1).trim();
  while (rest) {
    const read = readValue(rest);
    if (!read) return null;
    values.push(read.value);
    rest = rest.slice(read.end).trim();
    if (!rest) break;
    if (!rest.startsWith(",")) return null;
    rest = rest.slice(1).trim();
  }
  return values.length ? values : null;
}

/** A clause as { name, op, values }; null when it is not a plain `field op value`. */
function readClause(clause) {
  const match = CLAUSE.exec(clause);
  if (!match) return null;
  const op = match[2].replace(/\s+/g, " ").toLowerCase().replace("<>", "!=").replace("==", "=");
  let values;
  if (op === "in" || op === "not in") values = readList(match[3]);
  else {
    const rest = match[3].trim();
    const read = readValue(rest);
    values = read && rest.slice(read.end).trim() === "" ? [read.value] : null;
  }
  return { name: match[1].toLowerCase(), op, values };
}

const fieldFor = (spec, name) => spec.find((f) => f.key === name || f.aliases.includes(name));

/** The spelled values matched to what the pill offers; null when a value is unknown. */
function knownValues(values, known) {
  const resolved = values.map((v) => known.find((k) => k.toLowerCase() === v.toLowerCase()));
  return resolved.includes(undefined) ? null : unique(resolved);
}

/** The pill values a clause stands for, or null when a pill cannot express it. */
function includeOf(spec, clause) {
  const parts = readClause(clause);
  const field = parts?.values ? fieldFor(spec, parts.name) : undefined;
  if (!field || !field.operators.includes(parts.op)) return null;
  const { op, values } = parts;
  let kept;
  if (op === "=" || op === "in") kept = knownValues(values, field.choices);
  else if (op === "~") {
    const wanted = values[0].toLowerCase();
    kept = wanted ? field.choices.filter((c) => c.toLowerCase().includes(wanted)) : null;
  } else {
    if (!/^-?[0-9]+$/.test(values[0])) return null;
    const bound = Number(values[0]);
    kept = field.choices.filter((c) => {
      const n = Number(c);
      return op === ">" ? n > bound : op === ">=" ? n >= bound : op === "<" ? n < bound : n <= bound;
    });
  }
  return kept?.length ? { field, values: kept } : null;
}

/** The values a clause excludes (`!=`, `not in`, `not field =`), when a pill can show it. */
function excludeOf(spec, clause) {
  const negated = /^not\s+([\s\S]+)$/i.exec(clause.trim());
  const parts = readClause(negated ? negated[1].trim() : clause);
  const field = parts?.values ? fieldFor(spec, parts.name) : undefined;
  if (!field) return null;
  if (!(negated ? ["=", "in"] : ["!=", "not in"]).includes(parts.op)) return null;
  const values = knownValues(parts.values, field.choices);
  return values?.length ? { field, values } : null;
}

const typed = (field, values) => (field.numeric ? values.map(Number) : values);

/** The query text the pills stand for, followed by the text the state already carried. */
export function queryFromFilters(state, spec) {
  const clauses = [];
  for (const field of spec) {
    const values = (state.values[field.key] ?? []).map((v) => queryValue(String(v)));
    const name = field.aliases[0];
    if (field.all || values.length === 1) clauses.push(...values.map((v) => `${name} = ${v}`));
    else if (values.length) clauses.push(`${name} in (${values.join(", ")})`);
  }
  // `and` binds tighter than `or`, so an unparenthesised tail would change meaning.
  if (state.query) clauses.push(hasTopLevelOr(state.query) ? `(${state.query})` : state.query);
  return clauses.join(" and ");
}

/**
 * Read the include pills out of a query, leaving the rest as text. Repeated clauses intersect
 * (`priority >= 3 and priority <= 4`), except labels, which add up. A top-level `or` cannot be
 * split without regrouping it, so it stays whole.
 */
export function filtersFromQuery(text, spec) {
  const picked = Object.fromEntries(spec.map((f) => [f.key, []]));
  const rest = [];
  for (const clause of hasTopLevelOr(text) ? [text.trim()] : splitClauses(text)) {
    const read = includeOf(spec, clause);
    const chosen = read ? picked[read.field.key] : [];
    const kept = !read
      ? []
      : !chosen.length
        ? read.values
        : read.field.all
          ? unique([...chosen, ...read.values])
          : chosen.filter((v) => read.values.includes(v));
    if (kept.length) picked[read.field.key] = kept;
    else rest.push(clause);
  }
  const values = Object.fromEntries(spec.map((f) => [f.key, typed(f, picked[f.key])]));
  return { values, query: rest.join(" and ") || undefined };
}

const pillClauses = (query) => {
  const text = query?.trim();
  return text && !hasTopLevelOr(text) ? splitClauses(text) : [];
};

/** The values each pill shows as excluded, read from the query text. */
export function excludedValues(state, spec) {
  const excluded = emptyValues(spec);
  for (const clause of pillClauses(state.query)) {
    const read = excludeOf(spec, clause);
    if (!read) continue;
    const key = read.field.key;
    excluded[key] = unique([...excluded[key], ...typed(read.field, read.values)]);
  }
  return excluded;
}

/** The query text no pill shows. */
export function queryRest(state, spec) {
  const text = state.query?.trim();
  if (!text) return undefined;
  if (hasTopLevelOr(text)) return text;
  return splitClauses(text).filter((c) => !excludeOf(spec, c)).join(" and ") || undefined;
}

/** Drop the text no pill shows, keeping the clauses an exclude pill is displaying. */
export function withoutQueryRest(state, spec) {
  const kept = pillClauses(state.query).filter((c) => excludeOf(spec, c));
  return { ...state, query: kept.join(" and ") || undefined };
}

/** Rewrite one pill's exclusions; null when the result would exceed the API's query cap. */
export function setExcluded(state, spec, key, values) {
  const field = spec.find((f) => f.key === key);
  const text = state.query?.trim() ?? "";
  const head =
    text && !hasTopLevelOr(text)
      ? splitClauses(text).filter((c) => excludeOf(spec, c)?.field.key !== key).join(" and ")
      : text && values.length
        ? `(${text})`
        : text;
  const added = values.map((v) => `${field.aliases[0]} != ${queryValue(String(v))}`);
  const query = [head, ...added].filter(Boolean).join(" and ");
  return query.length > MAX_QUERY ? null : { ...state, query: query || undefined };
}

/**
 * Whether the text itself asks for particular statuses. "Show completed" and "Show backlog" must
 * then step aside, as they do for a status pill, or `status = done` would always come back empty.
 */
export function queryPicksStatus(query, spec) {
  return pillClauses(query).some((clause) => {
    if (includeOf(spec, clause)?.field.key === "status") return true;
    const parts = readClause(clause);
    return parts?.name === "category" && ["=", "in"].includes(parts.op);
  });
}
