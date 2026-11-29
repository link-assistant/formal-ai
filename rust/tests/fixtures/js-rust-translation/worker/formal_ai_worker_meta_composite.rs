// meta-language:self-translation:v1 source=JavaScript target=Rust sha256=e4c1c124e9c1b123fb2b7f341f09d4d8b472a2d1ba0eeea0909d576da11c10f5 bytes=6863
// formal-ai:projection translated blocks verbatim; carried items keep their marker and refused construct (scripts/translate-js-rust.mjs)

// meta-language:carried JavaScript function_declaration (unsupported)
// formal-ai:refusal method call .split()
// formal-ai:blockers arrow callback of .filter() | arrow callback of .map() | arrow callback of .some() | global call String() | global value Boolean | method call .filter() | method call .map() | method call .some() | method call .split() | method call .test() | object without a $ tag | regular expression

// meta-language:carried JavaScript function_declaration (unsupported)
// formal-ai:refusal JSDoc type {…}
// formal-ai:blockers JSDoc type {…} | arrow callback of .every() | arrow callback of .filter() | arrow callback of .flatMap() | arrow callback of .map() | arrow callback of .some() | assignment of a field or element | async function | field access | method call .emit() | method call .every() | method call .filter() | method call .flatMap() | method call .join() | method call .map() | method call .push() | method call .some() | null | object without a $ tag

// meta-language:carried JavaScript function_declaration (syntax)
// formal-ai:refusal syntax: @param needs a type and a name
// formal-ai:blockers JSDoc type {…} | arrow callback of .every() | arrow callback of .filter() | arrow callback of .map() | destructuring | field access | method call .entries() | method call .every() | method call .filter() | method call .join() | method call .map() | method call .push() | null | object without a $ tag

// meta-language:carried JavaScript function_declaration (unsupported)
// formal-ai:refusal Array.isArray
// formal-ai:blockers Array.isArray | arrow callback of .find() | arrow function | field access | global call String() | method call .find() | method call .has() | method call .set() | object without a $ tag

// meta-language:carried JavaScript function_declaration (unsupported)
// formal-ai:refusal JSDoc type {…}
// formal-ai:blockers Array.from | JSDoc type {…} | JSON.stringify | arrow callback of .sort() | destructuring | field access | global call String() | method call .clear() | method call .join() | method call .localeCompare() | method call .push() | method call .sort() | null | object without a $ tag

// meta-language:carried JavaScript function_declaration (unsupported)
// formal-ai:refusal JSDoc type {…}
// formal-ai:blockers JSDoc type {…} | call of a sibling function | field access | object spread | object without a $ tag

// meta-language:carried JavaScript lexical_declaration (unsupported)
// formal-ai:refusal method call .solveAnswer()
// formal-ai:blockers arrow function | async function | field access | method call .solveAnswer() | method call .some() | object without a $ tag | optional chaining | undefined
