// DomUtils 4 moved the node type guards to domhandler. Cheerio's selector
// engine still uses the DomUtils namespace as its entire adapter.
export * from 'domutils-modern';
export {hasChildren, isCDATA, isComment, isDirective, isDocument, isTag, isText} from 'domhandler';
