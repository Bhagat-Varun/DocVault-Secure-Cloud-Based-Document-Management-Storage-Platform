/**
 * A deliberately tiny syntax highlighter.
 *
 * It runs on one line at a time and only classifies comments, strings,
 * numbers and keywords. That covers the "scan a config/log/source file"
 * case that matters in a preview, with no parser download.
 */

const KEYWORDS = {
  javascript: 'const let var function return if else for while do switch case break continue new class extends import from export default async await try catch finally throw typeof instanceof this null undefined true false static get set of in delete void yield super',
  typescript: 'const let var function return if else for while do switch case break continue new class extends import from export default async await try catch finally throw typeof instanceof this null undefined true false static get set of in delete void yield super interface type enum implements namespace declare readonly public private protected abstract as satisfies',
  python: 'def class return if elif else for while break continue import from as pass raise try except finally with lambda yield global nonlocal assert del in is not and or None True False async await match case self',
  java: 'public private protected class interface extends implements static final void int long double float boolean char byte short new return if else for while do switch case break continue import package this super try catch finally throw throws abstract synchronized volatile transient native instanceof enum record sealed',
  kotlin: 'fun val var class object interface data sealed enum if else when for while do return import package private public internal protected override open abstract companion init this super try catch finally throw object by in is as null true false',
  c: 'int long short char float double void struct union enum typedef static extern const volatile unsigned signed if else for while do switch case break continue return sizeof goto register inline',
  cpp: 'int long short char float double void struct union enum typedef static extern const volatile unsigned signed if else for while do switch case break continue return sizeof class public private protected virtual override template typename namespace using new delete this nullptr true false try catch throw auto constexpr',
  csharp: 'public private protected internal class interface struct enum static void int long string bool double float decimal var new return if else for foreach while do switch case break continue using namespace try catch finally throw this base null true false async await override virtual abstract sealed record',
  go: 'package import func var const type struct interface map chan go defer select case switch if else for range return break continue nil true false string int int64 float64 bool byte rune error make new',
  rust: 'fn let mut const static struct enum impl trait pub use mod crate self super match if else for while loop return break continue where as in unsafe async await move dyn ref type Some None Ok Err true false',
  ruby: 'def class module end if elsif else unless while until for do return yield require include extend attr_reader attr_accessor begin rescue ensure raise nil true false self new lambda proc',
  php: 'function class interface trait extends implements public private protected static final abstract const return if else elseif foreach for while do switch case break continue new echo print require include namespace use try catch finally throw as null true false',
  swift: 'func let var class struct enum protocol extension import if else guard for while repeat switch case break continue return throw throws try catch defer init deinit self super nil true false public private internal fileprivate open static final override',
  shell: 'if then else elif fi for while do done case esac function return export local readonly in select until time echo cd source alias unset eval exec set shift trap',
  powershell: 'function param if else elseif foreach for while do switch return try catch finally throw begin process end filter in -eq -ne -gt -lt -and -or -not',
  sql: 'select from where insert into values update set delete create table alter drop index join left right inner outer on group by order having limit offset union all as and or not null is in like between distinct case when then else end primary key foreign references default unique',
  css: 'important media supports keyframes import font-face root',
}

const LINE_COMMENTS = {
  javascript: ['//'],
  typescript: ['//'],
  java: ['//'],
  kotlin: ['//'],
  c: ['//'],
  cpp: ['//'],
  csharp: ['//'],
  go: ['//'],
  rust: ['//'],
  swift: ['//'],
  php: ['//', '#'],
  shell: ['#'],
  python: ['#'],
  ruby: ['#'],
  yaml: ['#'],
  toml: ['#'],
  ini: ['#', ';'],
  powershell: ['#'],
  sql: ['--'],
  dockerfile: ['#'],
  makefile: ['#'],
  graphql: ['#'],
  hcl: ['#', '//'],
}

const BLOCK_COMMENT_LANGS = new Set([
  'javascript',
  'typescript',
  'java',
  'kotlin',
  'c',
  'cpp',
  'csharp',
  'go',
  'rust',
  'swift',
  'php',
  'css',
])

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const cache = new Map()

function patternsFor(language) {
  if (cache.has(language)) return cache.get(language)
  const lineComments = LINE_COMMENTS[language] || []
  const commentBits = lineComments.map((token) => `${escapeRegExp(token)}.*$`)
  if (language === 'html' || language === 'xml') commentBits.push('<!--.*?-->')
  if (BLOCK_COMMENT_LANGS.has(language)) commentBits.push('/\\*.*?\\*/')
  if (language === 'sql') commentBits.push('/\\*.*?\\*/')

  const source = [
    commentBits.length ? `(${commentBits.join('|')})` : null,
    `("(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|\`(?:\\\\.|[^\`\\\\])*\`)`,
    '(\\b\\d[\\d_.]*\\b)',
    '(\\b[A-Za-z_$][\\w$]*\\b)',
  ]
    .filter(Boolean)
    .join('|')

  const compiled = {
    regex: new RegExp(source, 'g'),
    keywords: new Set((KEYWORDS[language] || '').split(/\s+/).filter(Boolean)),
    hasComments: commentBits.length > 0,
  }
  cache.set(language, compiled)
  return compiled
}

/**
 * Tokenise a single line.
 * @returns {Array<{ text: string, type: string|null }>}
 */
export function highlightLine(line, language) {
  if (!line) return []
  const { regex, keywords, hasComments } = patternsFor(language)
  regex.lastIndex = 0
  const tokens = []
  let lastIndex = 0
  let match
  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ text: line.slice(lastIndex, match.index), type: null })
    }
    const text = match[0]
    let type = null
    if (match[1] && hasComments) type = 'comment'
    else if (match[2]) type = 'string'
    else if (match[3]) type = 'number'
    else if (match[4] && keywords.has(text)) type = 'keyword'
    tokens.push({ text, type })
    lastIndex = match.index + text.length
    if (text.length === 0) regex.lastIndex += 1
    if (tokens.length > 200) break
  }
  if (lastIndex < line.length) {
    tokens.push({ text: line.slice(lastIndex), type: null })
  }
  return tokens
}

export function supportsHighlighting(language) {
  return Boolean(language && (KEYWORDS[language] || LINE_COMMENTS[language]))
}
